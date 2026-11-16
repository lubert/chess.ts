import { Chess } from '../src/chess'

const PGN = '1. e4 e5 2. Nf3 (2. Nc3 Nf6) 2... Nc6 *'

function game() {
  const chess = new Chess()
  chess.loadPgn(PGN)
  return chess
}

function bumps(edit: (chess: Chess) => unknown) {
  const chess = game()
  const before = chess.revision
  edit(chess)
  return chess.revision !== before
}

describe('revision', () => {
  it.each<[string, (chess: Chess) => unknown]>([
    ['loadPgn', (c) => c.loadPgn(PGN)],
    ['load', (c) => c.load('8/8/8/8/8/8/8/K1k5 w - - 0 1')],
    ['clear', (c) => c.clear()],
    ['putPiece', (c) => c.putPiece({ type: 'q', color: 'w' }, 'e4')],
    ['removePiece', (c) => c.removePiece('a1')],
    ['a new move', (c) => c.move('d4')],
    [
      'a new variation',
      (c) => (c.undoAll(), c.move('e4', { asVariation: true })),
    ],
    ['setComment', (c) => c.setComment('x', '1')],
    ['deleteComment', (c) => c.deleteComment('1')],
    ['setStartingComment', (c) => c.setStartingComment('x', '1')],
    ['deleteStartingComment', (c) => c.deleteStartingComment('1')],
    ['deleteComments', (c) => c.deleteComments()],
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
    ['setCurrentNode', (c) => c.setCurrentNode('1')],
    ['undo', (c) => c.undo()],
    ['undoAll and redoAll', (c) => (c.undoAll(), c.redoAll())],
    ['redo', (c) => (c.undoAll(), c.redo())],
    ['a move already in the tree', (c) => (c.undoAll(), c.move('e4'))],
    ['a dry run', (c) => c.move('a3', { dry_run: true })],
    ['an illegal move', (c) => c.move('e5')],
    ['deleteRemainingMoves at a leaf', (c) => c.deleteRemainingMoves('4')],
    ['reading the game', (c) => (c.pgn(), c.fen(), c.moves(), c.history())],
  ])('stays for %s', (_, look) => {
    const chess = game()
    const before = chess.revision
    look(chess)
    expect(chess.revision).toBe(before)
  })

  it('stays when a nag is added again', () => {
    const chess = game()
    chess.addNag(1, '1')
    const before = chess.revision
    chess.addNag(1, '1')
    expect(chess.revision).toBe(before)
  })

  it('is unique across instances and clones', () => {
    const a = game()
    const b = game()
    expect(a.revision).not.toBe(b.revision)
    expect(a.clone().revision).not.toBe(a.revision)
  })
})
