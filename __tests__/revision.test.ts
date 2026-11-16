import { Chess } from '../src/chess'

const PGN = '1. e4 e5 2. Nf3 (2. Nc3 Nf6) 2... Nc6 *'
const COMMENTED = '{start} 1. {pre} e4 {after} e5 2. Nf3 *'

function game() {
  const chess = new Chess()
  chess.loadPgn(PGN)
  return chess
}

function bumps(edit: (chess: Chess) => unknown, pgn = PGN) {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const before = chess.revision
  edit(chess)
  return chess.revision !== before
}

describe('revision', () => {
  it.each<[string, (chess: Chess) => unknown]>([
    ['loadPgn', (c) => c.loadPgn(PGN)],
    ['load', (c) => c.load('8/8/8/8/8/8/8/K1k5 w - - 0 1')],
    ['clear', (c) => c.clear()],
    ['clear keeping headers', (c) => c.clear(true)],
    ['reset', (c) => c.reset()],
    ['putPiece', (c) => c.putPiece({ type: 'q', color: 'w' }, 'e4')],
    ['removePiece', (c) => c.removePiece('a1')],
    ['a new move', (c) => c.move('d4')],
    [
      'a new variation',
      (c) => (c.undoAll(), c.move('e4', { asVariation: true })),
    ],
    ['setComment', (c) => c.setComment('x', '1')],
    ['setStartingComment', (c) => c.setStartingComment('x', '1')],
    ['deleteNode', (c) => c.deleteNode('2')],
    ['addNag', (c) => c.addNag(1, '1')],
    ['setNags', (c) => c.setNags([1], '1')],
    ['promoteVariation', (c) => c.promoteVariation('2,-1')],
    ['demoteVariation', (c) => c.demoteVariation('3')],
    ['deleteVariation', (c) => c.deleteVariation([0, 0, 1])],
    ['deleteRemainingMoves', (c) => c.deleteRemainingMoves('1')],
    ['markChanged', (c) => c.markChanged()],
  ])('changes on %s', (_, edit) => {
    expect(bumps(edit)).toBe(true)
  })

  it.each<[string, (chess: Chess) => unknown]>([
    ['deleteComment', (c) => c.deleteComment('1')],
    ['deleteStartingComment', (c) => c.deleteStartingComment('1')],
    ['deleteComments', (c) => c.deleteComments()],
    ['a changed comment', (c) => c.setComment('other', '1')],
  ])('changes on %s of a comment there', (_, edit) => {
    expect(bumps(edit, COMMENTED)).toBe(true)
  })

  it.each<[string, (chess: Chess) => unknown]>([
    ['deleteComment', (c) => c.deleteComment('2')],
    ['deleteStartingComment', (c) => c.deleteStartingComment('2')],
    ['deleteComments', (c) => (c.deleteComments(), c.deleteComments())],
    ['the same comment', (c) => c.setComment('after', '1')],
    ['the same pre-comment', (c) => c.setStartingComment('pre', '1')],
    ['the same nags', (c) => (c.setNags([1, 2], '1'), c.setNags([1, 2], '1'))],
    ['a nag already there', (c) => (c.addNag(1, '1'), c.addNag(1, '1'))],
    ['a failed putPiece', (c) => c.putPiece({ type: 'x', color: 'w' }, 'e4')],
    ['deleteNode of the root', (c) => c.deleteNode('')],
    ['promoteVariation of a main line', (c) => c.promoteVariation('1')],
  ])('changes once at most for a no-op %s', (_, edit) => {
    const chess = new Chess()
    chess.loadPgn(COMMENTED)
    // Each case's second call (or only call) is the no-op being checked.
    const before = chess.revision
    edit(chess)
    const after = chess.revision
    edit(chess)
    expect(chess.revision).toBe(after)
    expect(after - before).toBeLessThanOrEqual(1)
  })

  it.each<[string, (chess: Chess) => unknown]>([
    ['setCurrentNode', (c) => c.setCurrentNode('1')],
    ['undo', (c) => c.undo()],
    ['undoAll and redoAll', (c) => (c.undoAll(), c.redoAll())],
    ['redo', (c) => (c.undoAll(), c.redo())],
    ['a move already in the tree', (c) => (c.undoAll(), c.move('e4'))],
    ['a dry run', (c) => c.move('a3', { dry_run: true })],
    [
      'a dry run of a known move',
      (c) => (c.undoAll(), c.move('e4', { dry_run: true })),
    ],
    [
      'a known move as an object',
      (c) => (c.undoAll(), c.move({ from: 'e2', to: 'e4' })),
    ],
    [
      'findChild and validateMoves',
      (c) => (c.findChild('d4'), c.validateMoves(['d4'])),
    ],
    [
      'deleteVariation of a line with no siblings',
      (c) => c.deleteVariation([0]),
    ],
    ['an illegal move', (c) => c.move('e5')],
    ['deleteRemainingMoves at a leaf', (c) => c.deleteRemainingMoves('4')],
    ['reading the game', (c) => (c.pgn(), c.fen(), c.moves(), c.history())],
  ])('stays for %s', (_, look) => {
    const chess = game()
    const before = chess.revision
    look(chess)
    expect(chess.revision).toBe(before)
  })

  it('hands out NAGs as a copy', () => {
    const chess = game()
    chess.addNag(1, '1')
    chess.getNags('1')!.push(2)
    expect(chess.getNags('1')).toEqual([1])
  })

  it('is unique across instances and clones', () => {
    const a = game()
    const b = game()
    expect(a.revision).not.toBe(b.revision)
    expect(new Chess().revision).not.toBe(new Chess().revision)
    expect(a.clone().revision).not.toBe(a.revision)
  })
})
