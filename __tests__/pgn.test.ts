import { loadPgn, walkPgn, addNag, isMainline } from '../src/pgn'
import { Chess } from '../src/chess'
import { moveToSan, getFen, loadFen } from '../src/move'
import { HexMove, BoardState, NodeModel } from '../src/interfaces/types'
import { TreeNode } from 'treenode.ts'
import { Nag } from '../src/interfaces/nag'
import { cloneBoardState, NodeState } from '../src/state'

describe('pgn', () => {
  describe('header whitespace', () => {
    it('parses headers padded inside the brackets', () => {
      const chess = new Chess()
      chess.loadPgn('[ Event "Title" ]\n\n1. e4 e5')
      expect(chess.header.Event).toEqual('Title')
      expect(chess.history()).toEqual(['e4', 'e5'])
    })

    it('parses indented headers', () => {
      const chess = new Chess()
      chess.loadPgn('  [Event "Title"]\n  [Site "Somewhere"]\n\n1. e4')
      expect(chess.header.Event).toEqual('Title')
      expect(chess.header.Site).toEqual('Somewhere')
    })

    it('keeps values that contain brackets and spaces intact', () => {
      const chess = new Chess()
      chess.loadPgn('[ Event  "A [odd]  name " ]\n\n1. e4')
      expect(chess.header.Event).toEqual('A [odd]  name ')
    })
  })

  describe('loadPgn', () => {
    it('works', () => {
      const fen = '4q2k/2r1r3/4PR1p/p1p5/P1Bp1Q1P/1P6/6P1/6K1 b - - 4 41'
      const pgn = `
[Event "Reykjavik WCh"]
[Site "Reykjavik WCh"]
[Date "1972.01.07"]
[EventDate "?"]
[Round "6"]
[Result "1-0"]
[White "Robert James Fischer"]
[Black "Boris Spassky"]
[ECO "D59"]
[WhiteElo "?"]
[BlackElo "?"]
[PlyCount "81"]

1. c4 e6 2. Nf3 d5 3. d4 Nf6 4. Nc3 Be7 5. Bg5 O-O 6. e3 h6
7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6
12. Qa4 c5 13. Qa3 Rc8 14. Bb5 a6 15. dxc5 bxc5 16. O-O Ra7
17. Be2 Nd7 18. Nd4 Qf8 19. Nxe6 fxe6 20. e4 d4 21. f4 Qe7
22. e5 Rb8 23. Bc4 Kh8 24. Qh3 Nf8 25. b3 a5 26. f5 exf5
27. Rxf5 Nh7 28. Rcf1 Qd8 29. Qg3 Re7 30. h4 Rbb7 31. e6 Rbc7
32. Qe5 Qe8 33. a4 Qd8 34. R1f2 Qe8 35. R2f3 Qd8 36. Bd3 Qe8
37. Qe4 Nf6 38. Rxf6 gxf6 39. Rxf6 Kg8 40. Bc4 Kh8 41. Qf4 1-0`

      const { tree, currentNode, header } = loadPgn(pgn)
      expect(getFen(currentNode.model.boardState)).toEqual(fen)
    })

    it('parses startingComment at beginning of game', () => {
      const pgn = '{Opening comment} 1. e4 e5'
      const chess = new Chess()
      chess.loadPgn(pgn)

      // The startingComment should be on the first move (e4)
      expect(chess.getStartingComment([0])).toEqual('Opening comment')
    })

    it('parses startingComment in variation', () => {
      // Variation after 1. e4: an alternative first move with a starting comment
      const pgn = '1. e4 ({Queens Pawn} 1. d4) e5'
      const chess = new Chess()
      chess.loadPgn(pgn)

      // The variation (1. d4) is the second child of the root node (index 1)
      // The startingComment "Queens Pawn" should be on that variation's first move
      expect(chess.getStartingComment([1])).toEqual('Queens Pawn')
    })

    it('round-trips PGN with startingComment', () => {
      const pgn = '{Opening} 1. e4 ({Alternative} 1. d4) e5'
      const chess = new Chess()
      chess.loadPgn(pgn)

      const exportedPgn = chess.pgn()
      // Should contain the starting comments
      expect(exportedPgn).toContain('{Opening}')
      expect(exportedPgn).toContain('{Alternative}')
    })

    it('parses simple mainline correctly', () => {
      const pgn = '1. e4 e5 2. Nc3 Nf6'
      const { tree, currentNode } = loadPgn(pgn)

      // Tree structure: root -> e4 -> e5 -> Nc3 -> Nf6
      expect(tree.isRoot).toBe(true)
      expect(tree.children.length).toBe(1)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.children.length).toBe(1)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(1)

      const Nc3 = e5.children[0]
      expect(moveToSan(e5.model.boardState, Nc3.model.move!)).toBe('Nc3')
      expect(Nc3.children.length).toBe(1)

      const Nf6 = Nc3.children[0]
      expect(moveToSan(Nc3.model.boardState, Nf6.model.move!)).toBe('Nf6')
      expect(Nf6.children.length).toBe(0)

      // currentNode should be the last move
      expect(currentNode).toBe(Nf6)

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 e5 2. Nc3 Nf6')
    })

    it('parses single variation after white move', () => {
      const pgn = '1. e4 (1. d4) 1...e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) has 2 children: e4 (mainline) and d4 (variation)
      // e4 has 1 child: e5
      // d4 has 0 children
      expect(tree.isRoot).toBe(true)
      expect(tree.children.length).toBe(2)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.children.length).toBe(1)

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.children.length).toBe(0)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(0)

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 (1. d4) 1...e5')
    })

    it('parses single variation after black move', () => {
      const pgn = '1. e4 e5 (1...c5) 2. Nf3'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 -> e5 (mainline) -> Nf3
      //                -> c5 (variation)
      expect(tree.isRoot).toBe(true)
      expect(tree.children.length).toBe(1)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.children.length).toBe(2)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(1)

      const c5 = e4.children[1]
      expect(moveToSan(e4.model.boardState, c5.model.move!)).toBe('c5')
      expect(c5.children.length).toBe(0)

      const Nf3 = e5.children[0]
      expect(moveToSan(e5.model.boardState, Nf3.model.move!)).toBe('Nf3')
      expect(Nf3.children.length).toBe(0)

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 e5 (1...c5) 2. Nf3')
    })

    it('parses sibling variations', () => {
      const pgn = '1. e4 (1. d4) (1. c4) 1...e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 (mainline) -> e5
      //        -> d4 (variation 1)
      //        -> c4 (variation 2)
      expect(tree.isRoot).toBe(true)
      expect(tree.children.length).toBe(3)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.children.length).toBe(1)

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.children.length).toBe(0)

      const c4 = tree.children[2]
      expect(moveToSan(tree.model.boardState, c4.model.move!)).toBe('c4')
      expect(c4.children.length).toBe(0)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(0)

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 (1. d4) (1. c4) 1...e5')
    })

    it('parses nested variations (variation of variation)', () => {
      const pgn = '1. e4 (1. d4 d5 (1...Nf6)) 1...e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 (mainline) -> e5
      //        -> d4 (variation) -> d5 (mainline of variation)
      //                          -> Nf6 (nested variation)
      expect(tree.isRoot).toBe(true)
      expect(tree.children.length).toBe(2)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.children.length).toBe(1)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(0)

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.children.length).toBe(2)

      const d5 = d4.children[0]
      expect(moveToSan(d4.model.boardState, d5.model.move!)).toBe('d5')
      expect(d5.children.length).toBe(0)

      const Nf6 = d4.children[1]
      expect(moveToSan(d4.model.boardState, Nf6.model.move!)).toBe('Nf6')
      expect(Nf6.children.length).toBe(0)

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 (1. d4 d5 (1...Nf6)) 1...e5')
    })

    it('parses regular comment after move', () => {
      const pgn = '1. e4 {good move} e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 {good move} -> e5
      expect(tree.children.length).toBe(1)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.comment).toBe('good move')
      expect(e4.children.length).toBe(1)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.model.comment).toBeUndefined()

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 {good move} 1...e5')
    })

    it('parses starting comment before first move', () => {
      const pgn = '{Opening comment} 1. e4 e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 [startingComment: Opening comment] -> e5
      expect(tree.children.length).toBe(1)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.startingComment).toBe('Opening comment')
      expect(e4.model.comment).toBeUndefined()

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('{Opening comment} 1. e4 e5')
    })

    it('parses starting comment in variation', () => {
      const pgn = '1. e4 ({Alternative} 1. d4) 1...e5'
      const { tree } = loadPgn(pgn)

      // Tree structure:
      // (root) -> e4 (mainline) -> e5
      //        -> d4 [startingComment: Alternative] (variation)
      expect(tree.children.length).toBe(2)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.startingComment).toBeUndefined()

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.model.startingComment).toBe('Alternative')

      // Round-trip: generate PGN back
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 ({Alternative} 1. d4) 1...e5')
    })

    it('parses variation with comment after move inside', () => {
      const pgn = "1. e4 (1. d4 {Queen's Pawn}) 1...e5"
      const { tree } = loadPgn(pgn)

      expect(tree.children.length).toBe(2)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.model.comment).toBe("Queen's Pawn")

      // Round-trip
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe("1. e4 (1. d4 {Queen's Pawn}) 1...e5")
    })

    it('parses mainline comment + variation with starting comment', () => {
      const pgn = '1. e4 {main line} ({Alternative} 1. d4) 1...e5'
      const { tree } = loadPgn(pgn)

      expect(tree.children.length).toBe(2)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.comment).toBe('main line')

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.model.startingComment).toBe('Alternative')

      // Round-trip
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 {main line} ({Alternative} 1. d4) 1...e5')
    })

    it('parses sibling variations with comments', () => {
      const pgn =
        "1. e4 {King's Pawn} ({Queen's Pawn} 1. d4) ({English} 1. c4) 1...e5"
      const { tree } = loadPgn(pgn)

      expect(tree.children.length).toBe(3)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.comment).toBe("King's Pawn")

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.model.startingComment).toBe("Queen's Pawn")

      const c4 = tree.children[2]
      expect(moveToSan(tree.model.boardState, c4.model.move!)).toBe('c4')
      expect(c4.model.startingComment).toBe('English')

      // Round-trip
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe(
        "1. e4 {King's Pawn} ({Queen's Pawn} 1. d4) ({English} 1. c4) 1...e5",
      )
    })

    it('parses nested variation with comments', () => {
      const pgn = '1. e4 (1. d4 d5 {solid} ({Indian} 1...Nf6)) 1...e5'
      const { tree } = loadPgn(pgn)

      expect(tree.children.length).toBe(2)

      const d4 = tree.children[1]
      expect(moveToSan(tree.model.boardState, d4.model.move!)).toBe('d4')
      expect(d4.children.length).toBe(2)

      const d5 = d4.children[0]
      expect(moveToSan(d4.model.boardState, d5.model.move!)).toBe('d5')
      expect(d5.model.comment).toBe('solid')

      const Nf6 = d4.children[1]
      expect(moveToSan(d4.model.boardState, Nf6.model.move!)).toBe('Nf6')
      expect(Nf6.model.startingComment).toBe('Indian')

      // Round-trip
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe(
        '1. e4 (1. d4 d5 {solid} ({Indian} 1...Nf6)) 1...e5',
      )
    })

    it('parses starting comment + move comment combined', () => {
      const pgn = '{Game start} 1. e4 {best by test} e5'
      const { tree } = loadPgn(pgn)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.startingComment).toBe('Game start')
      expect(e4.model.comment).toBe('best by test')

      // Round-trip
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('{Game start} 1. e4 {best by test} 1...e5')
    })

    it('parses nested variations (flattens to siblings)', () => {
      // Nested variation (1...d5) inside (1...c5) is flattened to sibling
      const pgn = '1. e4 e5 (1...c5 (1...d5) 2. Nf3)'
      const { tree } = loadPgn(pgn)

      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')

      // Expected tree structure (flattened):
      // e4 (children: 3)
      // ├── e5 (mainline)
      // ├── c5 (variation) -> Nf3
      // └── d5 (flattened from nested)
      expect(e4.children.length).toBe(3)

      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')

      const c5 = e4.children[1]
      expect(moveToSan(e4.model.boardState, c5.model.move!)).toBe('c5')
      expect(c5.children.length).toBe(1) // Only Nf3 continuation

      const Nf3 = c5.children[0]
      expect(moveToSan(c5.model.boardState, Nf3.model.move!)).toBe('Nf3')

      // d5 is now a sibling of c5, not a child
      const d5 = e4.children[2]
      expect(moveToSan(e4.model.boardState, d5.model.move!)).toBe('d5')

      // Round-trip produces flattened output
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe('1. e4 e5 (1...c5 2. Nf3) (1...d5)')
    })

    it('parses deeply nested variations (flattens all to siblings)', () => {
      // All nested variations are flattened to siblings of c5
      const pgn = '1. e4 e5 (1...c5 (1...d5 (1...b5)) 2. Nf3)'
      const { tree } = loadPgn(pgn)

      const e4 = tree.children[0]

      // Expected tree structure (flattened):
      // e4 (children: 4)
      // ├── e5 (mainline)
      // ├── c5 (variation) -> Nf3
      // ├── d5 (flattened)
      // └── b5 (flattened)
      expect(e4.children.length).toBe(4)

      const c5 = e4.children[1]
      expect(moveToSan(e4.model.boardState, c5.model.move!)).toBe('c5')
      expect(c5.children.length).toBe(1) // Only Nf3

      const Nf3 = c5.children[0]
      expect(moveToSan(c5.model.boardState, Nf3.model.move!)).toBe('Nf3')

      const d5 = e4.children[2]
      expect(moveToSan(e4.model.boardState, d5.model.move!)).toBe('d5')

      const b5 = e4.children[3]
      expect(moveToSan(e4.model.boardState, b5.model.move!)).toBe('b5')

      // Round-trip produces flattened output
      const chess = new Chess()
      chess.loadPgn(pgn)
      expect(chess.pgn()).toBe('1. e4 e5 (1...c5 2. Nf3) (1...d5) (1...b5)')
    })

    it('parses multiple nested variations at same level (flattens all)', () => {
      // Both d5 and b5 nested inside c5 variation are flattened to siblings
      const pgn = '1. e4 e5 (1...c5 (1...d5) (1...b5) 2. Nf3)'
      const { tree } = loadPgn(pgn)

      const e4 = tree.children[0]

      // Expected tree structure (flattened):
      // e4 (children: 4)
      // ├── e5 (mainline)
      // ├── c5 (variation) -> Nf3
      // ├── d5 (flattened)
      // └── b5 (flattened)
      expect(e4.children.length).toBe(4)

      const c5 = e4.children[1]
      expect(moveToSan(e4.model.boardState, c5.model.move!)).toBe('c5')
      expect(c5.children.length).toBe(1) // Only Nf3

      const Nf3 = c5.children[0]
      expect(moveToSan(c5.model.boardState, Nf3.model.move!)).toBe('Nf3')

      const d5 = e4.children[2]
      expect(moveToSan(e4.model.boardState, d5.model.move!)).toBe('d5')

      const b5 = e4.children[3]
      expect(moveToSan(e4.model.boardState, b5.model.move!)).toBe('b5')

      // Round-trip produces flattened output
      const chess = new Chess()
      chess.loadPgn(pgn)
      expect(chess.pgn()).toBe('1. e4 e5 (1...c5 2. Nf3) (1...d5) (1...b5)')
    })

    it('parses complex game with multiple variations and comments', () => {
      const pgn =
        "{A classic opening} 1. e4 {King's Pawn} e5 ({Sicilian} 1...c5 2. Nf3) 2. Nf3 Nc6 ({Petroff} 2...Nf6 {equal game})"
      const { tree } = loadPgn(pgn)

      // Root -> e4
      const e4 = tree.children[0]
      expect(moveToSan(tree.model.boardState, e4.model.move!)).toBe('e4')
      expect(e4.model.startingComment).toBe('A classic opening')
      expect(e4.model.comment).toBe("King's Pawn")
      expect(e4.children.length).toBe(2)

      // e4 -> e5 (mainline)
      const e5 = e4.children[0]
      expect(moveToSan(e4.model.boardState, e5.model.move!)).toBe('e5')
      expect(e5.children.length).toBe(1)

      // e4 -> c5 (Sicilian variation)
      const c5 = e4.children[1]
      expect(moveToSan(e4.model.boardState, c5.model.move!)).toBe('c5')
      expect(c5.model.startingComment).toBe('Sicilian')
      expect(c5.children.length).toBe(1)

      // c5 -> Nf3 (continuation in Sicilian)
      const Nf3InSicilian = c5.children[0]
      expect(moveToSan(c5.model.boardState, Nf3InSicilian.model.move!)).toBe(
        'Nf3',
      )

      // e5 -> Nf3 (mainline)
      const Nf3 = e5.children[0]
      expect(moveToSan(e5.model.boardState, Nf3.model.move!)).toBe('Nf3')
      expect(Nf3.children.length).toBe(2)

      // Nf3 -> Nc6 (mainline)
      const Nc6 = Nf3.children[0]
      expect(moveToSan(Nf3.model.boardState, Nc6.model.move!)).toBe('Nc6')

      // Nf3 -> Nf6 (Petroff variation)
      const Nf6 = Nf3.children[1]
      expect(moveToSan(Nf3.model.boardState, Nf6.model.move!)).toBe('Nf6')
      expect(Nf6.model.startingComment).toBe('Petroff')
      expect(Nf6.model.comment).toBe('equal game')

      // Round-trip
      // Note: 1...e5 has move number because {King's Pawn} is intervening annotation
      const chess = new Chess()
      chess.loadPgn(pgn)
      const exportedPgn = chess.pgn()
      expect(exportedPgn).toBe(
        "{A classic opening} 1. e4 {King's Pawn} 1...e5 ({Sicilian} 1...c5 2. Nf3) 2. Nf3 Nc6 ({Petroff} 2...Nf6 {equal game})",
      )
    })
  })

  describe('startingComment methods', () => {
    it('getStartingComment returns undefined when no starting comment', () => {
      const chess = new Chess()
      chess.move('e4')
      expect(chess.getStartingComment()).toBeUndefined()
    })

    it('setStartingComment sets starting comment', () => {
      const chess = new Chess()
      chess.move('e4')
      chess.setStartingComment('A bold opening')
      expect(chess.getStartingComment()).toEqual('A bold opening')
    })

    it('deleteStartingComment removes and returns starting comment', () => {
      const chess = new Chess()
      chess.move('e4')
      chess.setStartingComment('A bold opening')
      const deleted = chess.deleteStartingComment()
      expect(deleted).toEqual('A bold opening')
      expect(chess.getStartingComment()).toBeUndefined()
    })

    it('getStartingComments returns all starting comments', () => {
      const chess = new Chess()
      chess.move('e4')
      chess.setStartingComment('First move')
      chess.move('e5')
      chess.setStartingComment('Response')

      const comments = chess.getStartingComments('indices')
      expect(Object.keys(comments).length).toEqual(2)
    })

    it('deleteComments also removes starting comments', () => {
      const chess = new Chess()
      chess.move('e4')
      chess.setComment('After move comment')
      chess.setStartingComment('Before move comment')

      chess.deleteComments()

      expect(chess.getComment()).toBeUndefined()
      expect(chess.getStartingComment()).toBeUndefined()
    })
  })

  describe('walkPgn', () => {
    it('walks mainline moves with correct SANs', () => {
      const pgn = '1. e4 e5 2. Nf3 Nc6'
      const sans: string[] = []
      walkPgn(pgn, {
        onMove: (move) => {
          sans.push(move.san!)
        },
      })
      expect(sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
    })

    it('walks a full game and reaches correct final FEN', () => {
      const expectedFen =
        '4q2k/2r1r3/4PR1p/p1p5/P1Bp1Q1P/1P6/6P1/6K1 b - - 4 41'
      const pgn = `[Event "Reykjavik WCh"]
[Result "1-0"]

1. c4 e6 2. Nf3 d5 3. d4 Nf6 4. Nc3 Be7 5. Bg5 O-O 6. e3 h6
7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6
12. Qa4 c5 13. Qa3 Rc8 14. Bb5 a6 15. dxc5 bxc5 16. O-O Ra7
17. Be2 Nd7 18. Nd4 Qf8 19. Nxe6 fxe6 20. e4 d4 21. f4 Qe7
22. e5 Rb8 23. Bc4 Kh8 24. Qh3 Nf8 25. b3 a5 26. f5 exf5
27. Rxf5 Nh7 28. Rcf1 Qd8 29. Qg3 Re7 30. h4 Rbb7 31. e6 Rbc7
32. Qe5 Qe8 33. a4 Qd8 34. R1f2 Qe8 35. R2f3 Qd8 36. Bd3 Qe8
37. Qe4 Nf6 38. Rxf6 gxf6 39. Rxf6 Kg8 40. Bc4 Kh8 41. Qf4 1-0`

      let lastState: BoardState | undefined
      walkPgn(pgn, {
        onMove: (_move, boardState) => {
          lastState = boardState
        },
      })
      expect(getFen(lastState!)).toEqual(expectedFen)
    })

    it('returns correct headers', () => {
      const pgn = `[Event "Test"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 e5 1-0`

      const header = walkPgn(pgn, { onMove: () => {} })
      expect(header.Event).toBe('Test')
      expect(header.White).toBe('Alice')
      expect(header.Black).toBe('Bob')
      expect(header.Result).toBe('1-0')
    })

    it('handles variations with onStartVariation/onEndVariation', () => {
      const pgn = '1. e4 (1. d4) 1...e5'
      const events: string[] = []
      walkPgn(pgn, {
        onMove: (move) => {
          events.push(`move:${move.san}`)
        },
        onStartVariation: () => {
          events.push('start')
        },
        onEndVariation: () => {
          events.push('end')
        },
      })
      expect(events).toEqual(['move:e4', 'start', 'move:d4', 'end', 'move:e5'])
    })

    it('handles nested variations', () => {
      const pgn = '1. e4 (1. d4 d5 (1...Nf6)) 1...e5'
      const events: string[] = []
      walkPgn(pgn, {
        onMove: (move) => {
          events.push(`move:${move.san}`)
        },
        onStartVariation: () => {
          events.push('start')
        },
        onEndVariation: () => {
          events.push('end')
        },
      })
      expect(events).toEqual([
        'move:e4',
        'start',
        'move:d4',
        'move:d5',
        'start',
        'move:Nf6',
        'end',
        'end',
        'move:e5',
      ])
    })

    it('board state is correct when re-entering mainline after variation', () => {
      const pgn = '1. e4 (1. d4) 1...e5 2. Nf3'
      const fens: string[] = []
      walkPgn(pgn, {
        onMove: (_move, boardState) => {
          fens.push(getFen(boardState))
        },
      })
      // After e4
      expect(fens[0]).toBe(
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      )
      // After d4 (variation)
      expect(fens[1]).toBe(
        'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1',
      )
      // After e5 (back to mainline after e4)
      expect(fens[2]).toBe(
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      )
      // After Nf3
      expect(fens[3]).toBe(
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      )
    })

    it('passes comments to the correct onMove call', () => {
      const pgn = '1. e4 {best by test} e5 {solid}'
      const comments: (string | undefined)[] = []
      walkPgn(pgn, {
        onMove: (_move, _boardState, comment) => {
          comments.push(comment)
        },
      })
      expect(comments).toEqual(['best by test', 'solid'])
    })

    it('passes starting comments', () => {
      const pgn = '{Opening comment} 1. e4 e5'
      const startingComments: (string | undefined)[] = []
      walkPgn(pgn, {
        onMove: (_move, _boardState, _comment, startingComment) => {
          startingComments.push(startingComment)
        },
      })
      expect(startingComments).toEqual(['Opening comment', undefined])
    })

    it('passes variation starting comments', () => {
      const pgn = '1. e4 ({Alternative} 1. d4) 1...e5'
      const results: { san: string; startingComment?: string }[] = []
      walkPgn(pgn, {
        onMove: (move, _boardState, _comment, startingComment) => {
          results.push({ san: move.san!, startingComment })
        },
      })
      expect(results).toEqual([
        { san: 'e4', startingComment: undefined },
        { san: 'd4', startingComment: 'Alternative' },
        { san: 'e5', startingComment: undefined },
      ])
    })

    it('passes NAGs to onMove', () => {
      const pgn = '1. e4 $1 e5 $2'
      const nags: (number[] | undefined)[] = []
      walkPgn(pgn, {
        onMove: (_move, _boardState, _comment, _startingComment, moveNags) => {
          nags.push(moveNags)
        },
      })
      expect(nags).toEqual([[1], [2]])
    })

    it('passes inline NAGs (! ? !! ?? !? ?!) to onMove', () => {
      const pgn = '1. e4! e5?'
      const nags: (number[] | undefined)[] = []
      walkPgn(pgn, {
        onMove: (_move, _boardState, _comment, _startingComment, moveNags) => {
          nags.push(moveNags)
        },
      })
      expect(nags[0]).toContain(1) // GOOD_MOVE
      expect(nags[1]).toContain(2) // MISTAKE
    })

    it('skipSan: true omits san on the fast path', () => {
      const pgn = '1. e4 e5'
      const moves: HexMove[] = []
      walkPgn(pgn, {
        skipSan: true,
        onMove: (move) => {
          moves.push({ ...move })
        },
      })
      expect(moves[0].san).toBeUndefined()
      expect(moves[1].san).toBeUndefined()
    })

    it('onMove returning false aborts parsing early', () => {
      const pgn = '1. e4 e5 2. Nf3 Nc6'
      const sans: string[] = []
      walkPgn(pgn, {
        onMove: (move) => {
          sans.push(move.san!)
          if (sans.length === 2) return false
        },
      })
      expect(sans).toEqual(['e4', 'e5'])
    })

    it('handles sibling variations', () => {
      const pgn = '1. e4 (1. d4) (1. c4) 1...e5'
      const events: string[] = []
      walkPgn(pgn, {
        onMove: (move) => {
          events.push(`move:${move.san}`)
        },
        onStartVariation: () => {
          events.push('start')
        },
        onEndVariation: () => {
          events.push('end')
        },
      })
      expect(events).toEqual([
        'move:e4',
        'start',
        'move:d4',
        'end',
        'start',
        'move:c4',
        'end',
        'move:e5',
      ])
    })

    it('handles FEN header for non-standard starting position', () => {
      const pgn = `[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]

1...e5 2. Nf3`
      const sans: string[] = []
      const header = walkPgn(pgn, {
        onMove: (move) => {
          sans.push(move.san!)
        },
      })
      expect(sans).toEqual(['e5', 'Nf3'])
      expect(header.FEN).toBe(
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      )
    })

    it('depth tracking via onStartVariation/onEndVariation', () => {
      const pgn = '1. e4 (1. d4 d5 (1...Nf6)) 1...e5'
      let depth = 0
      const depths: number[] = []
      walkPgn(pgn, {
        onMove: () => {
          depths.push(depth)
        },
        onStartVariation: () => {
          depth++
        },
        onEndVariation: () => {
          depth--
        },
      })
      // e4=0, d4=1, d5=1, Nf6=2, e5=0
      expect(depths).toEqual([0, 1, 1, 2, 0])
    })

    it('parses standalone NAG shortcuts (! ? !! ?? !? ?!)', () => {
      // Standalone NAG tokens separated by space from the move
      const pgn = '1. e4 ! e5 ? 2. Nf3 !! Nc6 ?? 3. Bc4 !? Bc5 ?!'
      const nags: (number[] | undefined)[] = []
      walkPgn(pgn, {
        onMove: (_move, _boardState, _comment, _startingComment, moveNags) => {
          nags.push(moveNags)
        },
      })
      expect(nags[0]).toContain(Nag.GOOD_MOVE) // !
      expect(nags[1]).toContain(Nag.MISTAKE) // ?
      expect(nags[2]).toContain(Nag.BRILLIANT_MOVE) // !!
      expect(nags[3]).toContain(Nag.BLUNDER) // ??
      expect(nags[4]).toContain(Nag.SPECULATIVE_MOVE) // !?
      expect(nags[5]).toContain(Nag.DUBIOUS_MOVE) // ?!
    })
  })
})

describe('addNag', () => {
  it('adds a NAG to a node without existing NAGs', () => {
    const boardState = loadFen(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )!
    const node = new TreeNode<NodeModel>(new NodeState({ boardState }))
    addNag(node, Nag.GOOD_MOVE)
    expect(node.model.nags).toEqual([Nag.GOOD_MOVE])
  })

  it('does not add duplicate NAGs', () => {
    const boardState = loadFen(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )!
    const node = new TreeNode<NodeModel>(new NodeState({ boardState }))
    addNag(node, Nag.GOOD_MOVE)
    addNag(node, Nag.GOOD_MOVE)
    expect(node.model.nags).toEqual([Nag.GOOD_MOVE])
  })
})

describe('isMainline', () => {
  it('returns true for root node', () => {
    const boardState = loadFen(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )!
    const root = new TreeNode<NodeModel>(new NodeState({ boardState }))
    expect(isMainline(root)).toBe(true)
  })

  it('returns true for mainline child', () => {
    const boardState = loadFen(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )!
    const root = new TreeNode<NodeModel>(new NodeState({ boardState }))
    const child = root.addModel(
      new NodeState({ boardState: cloneBoardState(boardState) }),
    )
    expect(isMainline(child)).toBe(true)
  })

  it('returns false for variation child', () => {
    const boardState = loadFen(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )!
    const root = new TreeNode<NodeModel>(new NodeState({ boardState }))
    root.addModel(new NodeState({ boardState: cloneBoardState(boardState) })) // child 0 (mainline)
    const variation = root.addModel(
      new NodeState({ boardState: cloneBoardState(boardState) }),
    ) // child 1
    expect(isMainline(variation)).toBe(false)
  })
})

describe('walkPgn edge cases', () => {
  it('handles line comments with ;', () => {
    const pgn = '1. e4 ;this is a comment\ne5'
    const comments: (string | undefined)[] = []
    walkPgn(pgn, {
      onMove: (_move, _boardState, comment) => {
        comments.push(comment)
      },
    })
    expect(comments[0]).toBe('this is a comment')
  })

  it('handles NAG added to pending move that has no existing nags', () => {
    const pgn = '1. e4 $1 $3 e5'
    const nags: (number[] | undefined)[] = []
    walkPgn(pgn, {
      onMove: (_move, _boardState, _comment, _startingComment, moveNags) => {
        nags.push(moveNags)
      },
    })
    expect(nags[0]).toContain(1)
    expect(nags[0]).toContain(3)
  })

  it('addPendingNag does nothing when no pending move', () => {
    // A NAG at the very start before any move - should be ignored
    const pgn = '$1 1. e4 e5'
    const nags: (number[] | undefined)[] = []
    walkPgn(pgn, {
      onMove: (_move, _boardState, _comment, _startingComment, moveNags) => {
        nags.push(moveNags)
      },
    })
    // The first move shouldn't have the orphaned NAG
    expect(nags[0]).toBeUndefined()
  })

  it('handles line comment as starting comment', () => {
    const pgn = ';Opening line comment\n1. e4 e5'
    const startingComments: (string | undefined)[] = []
    walkPgn(pgn, {
      onMove: (_move, _boardState, _comment, startingComment) => {
        startingComments.push(startingComment)
      },
    })
    expect(startingComments[0]).toBe('Opening line comment')
  })
})

describe('invalid FEN error paths', () => {
  it('walkPgn throws on invalid FEN in header (line 210)', () => {
    const pgn = '[FEN "invalid/fen"]\n\n1. e4'
    expect(() => walkPgn(pgn, { onMove: () => {} })).toThrow('Invalid FEN')
  })

  it('loadPgn throws on invalid FEN in header (line 432)', () => {
    const pgn = '[FEN "invalid/fen"]\n\n1. e4'
    expect(() => loadPgn(pgn)).toThrow('Invalid FEN')
  })
})

describe('tag value escaping', () => {
  it('escapes a quote so a real time-control event name stays one tag', () => {
    // 12,341 real games carry a `"` in a header, mostly `g/8'+2"` seconds.
    const chess = new Chess()
    chess.header.Event = `Internet Section 06A g/8'+2"`
    expect(chess.pgn()).toContain(`[Event "Internet Section 06A g/8'+2\\""]`)
  })

  it('escapes a backslash before a quote', () => {
    const chess = new Chess()
    chess.header.White = 'a"b\\c'
    expect(chess.pgn()).toContain('[White "a\\"b\\\\c"]')
  })

  it('maps a control character to a space', () => {
    const chess = new Chess()
    chess.header.Event = 'TUR Cup\t\t\t'
    expect(chess.pgn()).toContain('[Event "TUR Cup   "]')
  })

  it('leaves legal spaces alone', () => {
    const chess = new Chess()
    chess.header.Event = 'm 07th  12-18  '
    expect(chess.pgn()).toContain('[Event "m 07th  12-18  "]')
  })

  it('reads back exactly what it writes', () => {
    for (const v of [
      `Internet Section 06A g/8'+2"`,
      'a"b\\c',
      'ends with backslash\\',
      'ends with quote"',
      '\\"',
      '\\\\"',
    ]) {
      const out = new Chess()
      out.header.Event = v
      const back = new Chess()
      back.loadPgn(out.pgn())
      expect(back.header.Event).toEqual(v)
    }
  })

  it('still reads lax files the way it did before', () => {
    // An unescaped trailing quote, which is what Copy PGN wrote until now.
    const a = new Chess()
    a.loadPgn(`[Event "Internet Section 06A g/8'+2""]\n\n1. e4`)
    expect(a.header.Event).toEqual(`Internet Section 06A g/8'+2"`)
    // A bare backslash that is not an escape sequence.
    const b = new Chess()
    b.loadPgn('[Site "C:\\games"]\n\n1. e4')
    expect(b.header.Site).toEqual('C:\\games')
  })
})

describe('comment fidelity', () => {
  const comments = (pgn: string) => {
    const out: [string | undefined, string | undefined][] = []
    walkPgn(pgn, {
      onMove: (_move, _boardState, comment, startingComment) => {
        out.push([startingComment, comment])
      },
    })
    return out
  }

  it('keeps line breaks inside a comment', () => {
    expect(comments('1. e4 {one\ntwo} e5')[0]).toEqual([undefined, 'one\ntwo'])
    expect(comments('1. e4 {one\r\ntwo} e5')[0]).toEqual([
      undefined,
      'one\ntwo',
    ])
    expect(comments('1. e4 {  padded  } e5')[0]).toEqual([undefined, 'padded'])
  })

  it('joins consecutive comments rather than keeping the last', () => {
    expect(comments('{a} {b} 1. e4 {c} {d} e5')[0]).toEqual(['a b', 'c d'])
    expect(comments('1. e4 e5 2. Nf3 {x} ({y} {z} 2. Nc3) Nc6')[3]).toEqual([
      'y z',
      undefined,
    ])
  })

  it('reads on past a blank line inside a comment', () => {
    const chess = new Chess()
    chess.loadPgn('[Event "A"]\n\n1. e4 {one\n\ntwo} e5 1-0')
    expect(chess.history()).toEqual(['e4', 'e5'])
  })

  it('reads on past the blank line pgn-extract writes after a leading comment', () => {
    const chess = new Chess()
    chess.loadPgn('[Event "A"]\n\n{ before move one }\n\n1. e4 e5 1-0')
    expect(chess.history()).toEqual(['e4', 'e5'])
  })

  it('reads on past a blank line before the result', () => {
    const chess = new Chess()
    chess.loadPgn('[Event "A"]\n\n1. e4 e5\n\n2. Nf3 1-0')
    expect(chess.history()).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('stops at the blank line after the result', () => {
    const chess = new Chess()
    chess.loadPgn('[Event "A"]\n\n1. e4 1-0\n\n[Event "B"]\n\n1. d4 0-1')
    expect(chess.history()).toEqual(['e4'])
  })

  it('stops at the next tag roster when a game has no result', () => {
    const chess = new Chess()
    chess.loadPgn('[Event "A"]\n\n1. e4 e5\n\n[Event "B"]\n\n1. d4 d5')
    expect(chess.history()).toEqual(['e4', 'e5'])
  })

  it('folds a blank line inside a comment on write', () => {
    const chess = new Chess()
    chess.move('e4')
    chess.setComment('one\n\n\ntwo\r\n  \nthree')
    expect(chess.pgn()).toContain('{one\ntwo\nthree}')
  })

  it('moves a bracket off column one on write', () => {
    // A `[` in column one reads as the next game's tags to a line reader.
    const chess = new Chess()
    chess.move('e4')
    chess.setStartingComment('before\n[%cal Ge2e4]')
    chess.setComment('after\n[%csl Ge4]')
    expect(chess.pgn()).toContain(
      '{before\n [%cal Ge2e4]} 1. e4 {after\n [%csl Ge4]}',
    )
  })

  it('reads back what it writes', () => {
    const chess = new Chess()
    chess.move('e4')
    chess.setStartingComment('lead\nin')
    chess.setComment('one\ntwo')
    chess.move('e5')
    const back = new Chess()
    back.loadPgn(chess.pgn())
    expect(back.pgn()).toEqual(chess.pgn())
  })

  it('repairs a brace on write to the bracket it stands for', () => {
    // A `;` comment is the one way a brace reaches the writer.
    const cases: [string, string][] = [
      ['{35..Bg4}', '(35..Bg4)'],
      ['die einzige{!} entwickelte', 'die einzige(!) entwickelte'],
      ['p.166 [Chigorin}', 'p.166 [Chigorin]'],
      ['Brussels 1987 (41}', 'Brussels 1987 (41)'],
      ['CBM 65{Tsesarsky,I] (29)', 'CBM 65[Tsesarsky,I] (29)'],
      ['{Avrukh,B]', '[Avrukh,B]'],
      ['{=', '(='],
      ['ending} 33.Be7', 'ending) 33.Be7'],
      ["Reno{play-off(01) 10'}.The game", "Reno(play-off(01) 10').The game"],
      ['La {£f4 contrôle', 'La (£f4 contrôle'],
      ['¥(or ¤},§', '¥(or ¤),§'],
    ]
    for (const [raw, fixed] of cases) {
      const chess = new Chess()
      chess.loadPgn(`1. e4 ; ${raw}\n`)
      expect(chess.pgn()).toEqual(`1. e4 {${fixed}}`)
    }
  })
})

describe('comment after a variation', () => {
  it('reads it as the starting comment of the move that follows', () => {
    // The move's own comment is written before the `(`, so text after the
    // `)` introduces the next move.
    const starting: (string | undefined)[] = []
    walkPgn('1. e4 e5 2. Nf3 (2. Nc3) {Then after} 2... Nc6', {
      onMove: (_move, _boardState, _comment, startingComment) => {
        starting.push(startingComment)
      },
    })
    expect(starting).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'Then after',
    ])
  })
})

describe('comment with no move of its own', () => {
  it('reads a comment after a null move as its own', () => {
    const chess = new Chess()
    chess.loadPgn(
      '1. e4 e5 2. Bc4 {Necessary.} (2. -- {The threat is} 2... Qh4) 2... Nc6',
    )
    expect(chess.getComment([0, 0, 1])).toBe('The threat is')
    expect(chess.getStartingComment([0, 0, 1, 0])).toBeUndefined()
    expect(chess.pgn()).toBe(
      '1. e4 e5 2. Bc4 {Necessary.} (2. -- {The threat is} 2...Qh4) 2...Nc6',
    )
  })

  it('keeps a comment that ends a line on the move before it', () => {
    const chess = new Chess()
    chess.loadPgn('1. e4 e5 2. Nf3 (2. Nc3) {closing words}')
    expect(chess.pgn()).toBe('1. e4 e5 2. Nf3 {closing words} (2. Nc3)')
  })

  it('keeps a comment after a null move that ends its line', () => {
    const chess = new Chess()
    chess.loadPgn('1. e4 (1. -- {threat}) 1... e5')
    expect(chess.pgn()).toBe('1. e4 (1. -- {threat}) 1...e5')
  })
})

describe('annotations around a null move', () => {
  const pgnOf = (text: string) => {
    const chess = new Chess()
    chess.loadPgn(text)
    return chess.pgn()
  }

  it('keeps a starting comment waiting across a variation', () => {
    expect(pgnOf('1. e4 e5 2. Nf3 (2. Nc3) {between} (2. d4) 2... Nc6')).toBe(
      '1. e4 e5 2. Nf3 (2. Nc3) (2. d4) {between} 2...Nc6',
    )
  })

  it('gives a comment before a variation to the null move it follows', () => {
    const chess = new Chess()
    chess.loadPgn('1. e4 e5 2. -- {threat} (2. d4) 2... Nc6')
    expect(chess.getComment([0, 0, 0])).toBe('threat')
    expect(chess.pgn()).toBe('1. e4 e5 2. -- {threat} (2. d4) 2...Nc6')
  })

  it('gives the null move the starting comment before it', () => {
    const chess = new Chess()
    chess.loadPgn('1. e4 e5 2. Nf3 ({head} 2. -- {more} 2... Qh4) 2... Nc6')
    expect(chess.getStartingComment([0, 0, 1])).toBe('head')
    expect(chess.getComment([0, 0, 1])).toBe('more')
    expect(chess.pgn()).toBe(
      '1. e4 e5 2. Nf3 ({head} 2. -- {more} 2...Qh4) 2...Nc6',
    )
  })

  it('gives the null move the NAG after it', () => {
    const chess = new Chess()
    chess.loadPgn('1. e4 e5 2. -- $1 2... Nc6')
    expect(chess.getNags([0, 0, 0])).toEqual([1])
    expect(chess.getNags([0, 0])).toEqual([])
  })

  it('gives the move before a null move that could not be played its text', () => {
    // Black is in check, so the null move is skipped.
    const chess = new Chess()
    chess.loadPgn('1. e4 f5 2. Qh5+ -- $2 {forced} g6')
    expect(chess.getComment([0, 0, 0])).toBe('forced')
    expect(chess.getNags([0, 0, 0])).toEqual([2])
    expect(chess.history()).toEqual(['e4', 'f5', 'Qh5+', 'g6'])
  })

  it('leaves an unannotated null move unnumbered on the move after it', () => {
    expect(pgnOf('1. e4 e5 2. -- Nc6')).toBe('1. e4 e5 2. -- Nc6')
  })
})

describe('black move numbers follow the PGN export rule', () => {
  const pgnOf = (text: string) => {
    const chess = new Chess()
    chess.loadPgn(text)
    return chess.pgn()
  }

  it('numbers a black move only where a comment or variation breaks the flow', () => {
    expect(
      pgnOf('1. e4 {c} e5 2. Nf3 (2. Nc3 {x} Nc6) Nc6 (2... d6) 3. Bb5 *'),
    ).toBe(
      '1. e4 {c} 1...e5 2. Nf3 (2. Nc3 {x} 2...Nc6) 2...Nc6 (2...d6) 3. Bb5 *',
    )
  })

  it('leaves an unannotated black move unnumbered', () => {
    expect(pgnOf('1. e4 e5 2. Nf3 Nc6')).toBe('1. e4 e5 2. Nf3 Nc6')
  })

  it('leaves a black move after an unannotated null move unnumbered', () => {
    expect(pgnOf('1. e4 e5 2. -- Nc6')).toBe('1. e4 e5 2. -- Nc6')
  })

  it('numbers a black move that follows a commented null move inside a variation', () => {
    expect(pgnOf('1. e4 e5 2. Nf3 ({head} 2. -- {more} Qh4) Nc6')).toBe(
      '1. e4 e5 2. Nf3 ({head} 2. -- {more} 2...Qh4) 2...Nc6',
    )
  })
})

describe('header tag names', () => {
  it('keeps names with lower case, digits and underscores (PGN 8.1.1)', () => {
    const chess = new Chess()
    chess.loadPgn(
      '[Event "E"]\n[pcm_error "Another blunder"]\n[Clock2 "x"]\n[Result "*"]\n\n1. e4 *',
    )
    expect(chess.header).toMatchObject({
      Event: 'E',
      pcm_error: 'Another blunder',
      Clock2: 'x',
    })
    expect(chess.pgn()).toContain('[pcm_error "Another blunder"]')
  })
})
