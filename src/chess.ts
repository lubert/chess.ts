import { TreeNode } from 'treenode.ts'
import {
  makeMove,
  putPiece,
  loadFen,
  isChess960State,
  getPiece,
  removePiece,
  inCheck,
  inCheckmate,
  inStalemate,
  insufficientMaterial,
  getBoard,
  validateMove,
  nodeMove,
  ensureSan,
  hexMoveToMove,
  generateMoves,
  hexToMove,
  moveToSan,
  isAttacked,
  isAttacking,
  isThreatening,
  moveToUci,
  perft as perftFn,
} from './move'
import { Nag } from './interfaces/nag'
import { loadPgn, getPgn } from './pgn'
import {
  Color,
  NodeModel,
  HexMove,
  Move,
  Piece,
  BoardPiece,
  PartialMove,
  HeaderMap,
  CommentMap,
  Square,
  BoardState,
  PieceSymbol,
} from './interfaces/types'
import {
  file,
  isColor,
  isPieceSymbol,
  isSquare,
  isDefined,
  rank,
  canDemote,
  canPromote,
} from './utils'
import { boardToMap, mapToAscii } from './board'
import { hashBoardState } from './hash'
import { DEFAULT_POSITION, SQUARES, BITS } from './constants'
import { FenErrorType, validateFen } from './fen'
import {
  cloneBoardState,
  cloneNodeState,
  defaultBoardState,
  NodeState,
} from './state'

// Shared by every instance, so a new or cloned game never reuses a number.
let lastRevision = 0

/** @public */
export type ChessOptions = {
  chess960?: boolean
}

/** @public */
export class Chess {
  /** @internal */
  protected _tree!: TreeNode<NodeModel>

  /** @internal */
  protected _currentNode!: TreeNode<NodeModel>

  // Declared per load(): each position states its own variant.
  /** @internal */
  private _chess960: boolean = false

  /** @internal */
  private _revision = ++lastRevision

  /** @public */
  public header: HeaderMap = {}

  /**
   * The Chess() constructor takes an optional FEN string and/or options object.
   *
   * @example
   * ```js
   * // board defaults to the starting position when called with no parameters
   * const chess = new Chess()
   *
   * // pass in a FEN string to load a particular position
   * const chess = new Chess(
   *     'r1k4r/p2nb1p1/2b4p/1p1n1p2/2PP4/3Q1NB1/1P3PPP/R5K1 b - c3 0 19'
   * )
   *
   * // enable Chess960 mode
   * const chess = new Chess({ chess960: true })
   *
   * // Chess960 with a specific position
   * const chess = new Chess('rkrnnqbb/pppppppp/8/8/8/8/PPPPPPPP/RKRNNQBB w CQcq - 0 1', { chess960: true })
   * ```
   */
  constructor(fen?: string | ChessOptions, options?: ChessOptions) {
    if (typeof fen === 'object') {
      options = fen
      fen = undefined
    }
    if (!this.load(fen ?? DEFAULT_POSITION, { chess960: options?.chess960 })) {
      throw new Error('Error loading fen')
    }
  }

  /** Whether this instance is in Chess960 mode. @public */
  public get chess960(): boolean {
    return this._chess960
  }

  /**
   * The live board of the current node: read it, never write through it (a
   * write skips {@link Chess.revision} and leaves the cached FEN stale).
   * @public
   */
  public get state(): Readonly<BoardState> {
    return this.boardState
  }

  /**
   * The live internal root node; stable object identity until load()/clear()
   * replaces the tree. Mutating through .model mutates the game.
   * @public
   */
  public get tree(): Readonly<TreeNode<NodeModel>> {
    return this._tree
  }

  /**
   * The live internal current node; stable object identity until load()/clear()
   * replaces the tree. Mutating through .model mutates the game.
   */
  public get currentNode(): Readonly<TreeNode<NodeModel>> {
    return this._currentNode
  }

  /**
   * Changes whenever the tree or a node's content changes, never for a move of
   * the cursor alone. Unique across instances. Headers are not counted.
   * @public
   */
  public get revision(): number {
    return this._revision
  }

  /**
   * Bumps {@link Chess.revision}: call after editing nodes through `.model`
   * or the tree directly.
   * @public
   */
  public markChanged(): void {
    this._revision = ++lastRevision
  }

  /** @public */
  public setCurrentNode(key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node) return false

    this._currentNode = node
    return true
  }

  /** @internal */
  protected get boardState(): Readonly<BoardState> {
    return this._currentNode.model.boardState
  }

  protected set boardState(state: Readonly<BoardState>) {
    this._currentNode.model.boardState = state
    this.markChanged()
  }

  /** @internal **/
  protected get boardStates(): Readonly<BoardState>[] {
    return this.path.map((node) => node.model.boardState)
  }

  /** @internal **/
  protected get path(): Readonly<TreeNode<NodeModel>>[] {
    return this._currentNode.path()
  }

  /**
   * Clears the board and loads the Forsyth–Edwards Notation (FEN) string.
   *
   * @param fen - FEN string
   * @param options - Load options
   * @returns True if the position was successfully loaded, otherwise false.
   */
  public load(
    fen: string,
    options?: { positionOnly?: boolean; legal?: boolean; chess960?: boolean },
  ): boolean {
    const boardState = loadFen(fen, options)
    if (!boardState) {
      return false
    }

    // Loading a position declares its variant, derived from the position
    // unless the caller insists — so no caller has to remember to pass it.
    this._chess960 = options?.chess960 ?? isChess960State(boardState)
    this._tree = new TreeNode<NodeModel>(new NodeState({ boardState }))
    this._currentNode = this._tree
    this.markChanged()
    this.updateSetup()
    return true
  }

  /**
   * Clears the board.
   *
   * @example
   * ```js
   * chess.clear()
   * chess.fen()
   * // -> '8/8/8/8/8/8/8/8 w - - 0 1' <- empty board
   * ```
   */
  public clear(keepHeaders = false): void {
    this._tree = new TreeNode<NodeModel>(
      new NodeState({ boardState: defaultBoardState() }),
    )
    if (!keepHeaders) this.header = {}
    this._currentNode = this._tree
    this.markChanged()
    // An empty board declares no variant, same as any other position.
    this._chess960 = false
    this.updateSetup()
  }

  /**
   * Reset the board to the initial starting position.
   */
  public reset(): void {
    this.load(DEFAULT_POSITION)
  }

  /**
   * Returns the piece on the square.
   *
   * @example
   * ```js
   * chess.clear()
   * chess.put({ type: chess.PAWN, color: chess.BLACK }, 'a5') // put a black pawn on a5
   *
   * chess.get('a5')
   * // -> { type: 'p', color: 'b' },
   * chess.get('a6')
   * // -> null
   * ```
   *
   * @param square - e.g. 'e4'
   * @returns Copy of the piece or null
   */
  public getPiece(square: string): Piece | null {
    square = square.toLowerCase()
    if (!isSquare(square)) return null
    return getPiece(this.boardState, square)
  }

  /**
   * Returns a map of squares to pieces.
   *
   * @example
   * ```js
   * chess.clear()
   * chess.put({ type: chess.PAWN, color: chess.BLACK }, 'a5') // put a black pawn on a5
   *
   * chess.get('a5')
   * // -> { type: 'p', color: 'b' },
   * chess.get('a6')
   * // -> null
   * ```
   *
   * @param square - e.g. 'e4'
   * @returns Copy of the piece or null
   */
  public getPieces(): Record<string, Piece> {
    const pieces: Record<string, Piece> = {}
    const squares = Object.keys(SQUARES) as Square[]
    squares.forEach((square) => {
      const piece = this.getPiece(square)
      if (piece) pieces[square] = piece
    })
    return pieces
  }

  /**
   * Place a piece on the square where piece is an object with the form
   * `{ type: ..., color: ... }`. Returns true if the piece was successfully
   * placed, otherwise, the board remains unchanged and false is returned.
   * `put()` will fail when passed an invalid piece or square, or when two or
   * more kings of the same color are placed.
   *
   * @example
   * ```js
   * chess.clear()
   *
   * chess.put({ type: chess.PAWN, color: chess.BLACK }, 'a5') // put a black pawn on a5
   * // -> true
   * chess.put({ type: 'k', color: 'w' }, 'h1') // shorthand
   * // -> true
   *
   * chess.fen()
   * // -> '8/8/8/p7/8/8/8/7K w - - 0 0'
   *
   * chess.put({ type: 'z', color: 'w' }, 'a1') // invalid piece
   * // -> false
   *
   * chess.clear()
   *
   * chess.put({ type: 'k', color: 'w' }, 'a1')
   * // -> true
   *
   * chess.put({ type: 'k', color: 'w' }, 'h1') // fail - two kings
   * // -> false
   * ```
   *
   * @param piece - Object of the form `{ type: 'p', color: 'w' }`
   * @param square - e.g. `'e4'`
   * @returns True if placed successfully, otherwise false
   */
  public putPiece(
    piece: { type: string; color: string },
    square: string,
  ): boolean {
    if (
      !isPieceSymbol(piece.type) ||
      !isColor(piece.color) ||
      !isSquare(square)
    )
      return false

    const newState = putPiece(this.boardState, piece as Piece, square)
    if (newState) {
      this.boardState = newState
      this.updateSetup()
      return true
    }
    return false
  }

  /**
   * Remove and return the piece on `square`.
   *
   * @example
   * ```js
   * chess.clear()
   * chess.put({ type: chess.PAWN, color: chess.BLACK }, 'a5') // put a black pawn on a5
   * chess.put({ type: chess.KING, color: chess.WHITE }, 'h1') // put a white king on h1
   *
   * chess.remove('a5')
   * // -> { type: 'p', color: 'b' },
   * chess.remove('h1')
   * // -> { type: 'k', color: 'w' },
   * chess.remove('e1')
   * // -> null
   * ```
   *
   * @param square - e.g. 'e4'
   * @returns Piece or null
   */
  public removePiece(square: string): Piece | null {
    square = square.toLowerCase()
    if (!isSquare(square)) return null

    const piece = getPiece(this.boardState, square)
    if (!piece) return null

    const newState = removePiece(this.boardState, square)
    if (!newState) return null

    this.boardState = newState
    return piece
  }

  /**
   * Returns a list of legal moves from the current position. The function
   * takes an optional parameter for filtering move generation.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * chess.moves()
   * // -> [{ color: 'w', from: 'a2', to: 'a3',
   * //       flags: 'n', piece: 'p', san 'a3'
   * //       # a captured: key is included when the move is a capture
   * //       # a promotion: key is included when the move is a promotion
   * //     },
   * //     ...
   * //     ]
   * ```
   * {@link Move}
   */
  public moves(options?: {
    legal?: boolean
    piece?: PieceSymbol
    from?: Square | number
    to?: Square | number
  }): Move[] {
    const moves = generateMoves(this.boardState, options)
    return moves.map((move) => hexToMove(this.boardState, move))
  }

  /**
   * Returns a list of legal moves from the current position. The function
   * takes an optional parameter for filtering move generation.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * chess.sanMoves()
   * // -> ['a3', 'a4', 'b3', 'b4', 'c3', 'c4', 'd3', 'd4', 'e3', 'e4',
   * //     'f3', 'f4', 'g3', 'g4', 'h3', 'h4', 'Na3', 'Nc3', 'Nf3', 'Nh3']
   *
   * chess.sanMoves({ from: 'e2' })
   * // -> ['e3', 'e4']
   *
   * chess.sanMoves({ from: 'e9' }) // invalid square
   * // -> []
   * ```
   */
  public sanMoves(options?: {
    legal?: boolean
    piece?: PieceSymbol
    from?: Square | number
    to?: Square | number
  }): string[] {
    const moves = generateMoves(this.boardState, options)
    return moves.map((move) => moveToSan(this.boardState, move))
  }

  /**
   * Returns the FEN string for the current position.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * // make some moves
   * chess.move('e4')
   * chess.move('e5')
   * chess.move('f4')
   *
   * chess.fen()
   * // -> 'rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq - 0 2'
   * ```
   *
   * The ep square is emitted only if en passant is a legal move, so after
   * 1. e4 from the starting position the field is '-' rather than 'e3'.
   */
  public fen(): string {
    return this._currentNode.model.fen
  }

  /**
   * Long algebraic notation for a move played from the current position,
   * using the castling encoding this instance's variant calls for.
   *
   * Call it before playing the move, since it reads the current position to
   * resolve castling.
   *
   * @example
   * ```js
   * const chess = new Chess('4k3/8/8/8/8/8/8/4K2R w K - 0 1')
   * chess.moveToUci({ from: 'e1', to: 'g1' })
   * // -> 'e1g1'   king's destination
   *
   * const c960 = new Chess('rk2r3/pppppppp/8/8/8/8/PPPPPPPP/RK2R3 w KQkq - 0 1', { chess960: true })
   * c960.moveToUci({ from: 'b1', to: 'g1' })
   * // -> 'b1e1'   king captures rook
   * ```
   */
  public moveToUci(move: PartialMove): string {
    return moveToUci(move, this.boardState, { chess960: this._chess960 })
  }

  /**
   * Returns true or false if the side to move is in check.
   *
   * @example
   * ```js
   * const chess = new Chess(
   *     'rnb1kbnr/pppp1ppp/8/4p3/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 1 3'
   * )
   * chess.inCheck()
   * // -> true
   * ```
   */
  public inCheck(): boolean {
    return inCheck(this.boardState)
  }

  /**
   * Returns true or false if the side to move has been checkmated.
   *
   * @example
   * ```js
   * const chess = new Chess(
   *     'rnb1kbnr/pppp1ppp/8/4p3/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 1 3'
   * )
   * chess.inCheckmate()
   * // -> true
   * ```
   */
  public inCheckmate(): boolean {
    return inCheckmate(this.boardState)
  }

  /**
   * Returns true or false if the side to move has been stalemated.
   *
   * @example
   * ```js
   * const chess = new Chess('4k3/4P3/4K3/8/8/8/8/8 b - - 0 78')
   * chess.inStalemate()
   * // -> true
   * ```
   */
  public inStalemate(): boolean {
    return inStalemate(this.boardState)
  }

  /**
   * Returns true if the game is drawn due to insufficient material (K vs. K,
   * K vs. KB, or K vs. KN) otherwise false.
   *
   * @example
   * ```js
   * const chess = new Chess('k7/8/n7/8/8/8/8/7K b - - 0 1')
   * chess.insufficientMaterial()
   * // -> true
   * ```
   */
  public insufficientMaterial(): boolean {
    return insufficientMaterial(this.boardState)
  }

  /**
   * Returns true or false if the current board position has occurred three or more
   * times.
   *
   * @example
   * ```js
   * const chess = new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
   * // -> true
   * // rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq occurs 1st time
   * chess.inThreefoldRepetition()
   * // -> false
   *
   * chess.move('Nf3') chess.move('Nf6') chess.move('Ng1') chess.move('Ng8')
   * // rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq occurs 2nd time
   * chess.inThreefoldRepetition()
   * // -> false
   *
   * chess.move('Nf3') chess.move('Nf6') chess.move('Ng1') chess.move('Ng8')
   * // rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq occurs 3rd time
   * chess.inThreefoldRepetition()
   * // -> true
   * ```
   */
  public inThreefoldRepetition(): boolean {
    /* counts keyed by the two lanes of the Zobrist key, nested so that neither
     * lane alone decides a match and no key string has to be allocated
     */
    const counts = new Map<number, Map<number, number>>()

    const { boardStates } = this
    for (let i = 0; i < boardStates.length; i++) {
      const [lo, hi] = hashBoardState(boardStates[i])
      let byHi = counts.get(lo)
      if (!byHi) {
        byHi = new Map()
        counts.set(lo, byHi)
      }
      const seen = (byHi.get(hi) ?? 0) + 1
      byHi.set(hi, seen)
      if (seen >= 3) return true
    }
    return false
  }

  /**
   * Returns true or false if the game is drawn (50-move rule or insufficient material).
   * @example
   * ```js
   * const chess = new Chess('4k3/4P3/4K3/8/8/8/8/8 b - - 0 78')
   * chess.inDraw()
   * // -> true
   * ```
   */
  public inDraw(): boolean {
    /* ordered cheapest first: threefold walks the whole game history, so it
     * only runs when nothing else has already settled the question
     */
    return (
      this.boardState.half_moves >= 100 ||
      this.insufficientMaterial() ||
      this.inStalemate() ||
      this.inThreefoldRepetition()
    )
  }

  /**
   * Returns true if the game has ended via checkmate, stalemate, draw,
   * threefold repetition, or insufficient material. Otherwise, returns false.
   * @example
   * ```js
   * const chess = new Chess()
   * chess.gameOver()
   * // -> false
   *
   * // stalemate
   * chess.load('4k3/4P3/4K3/8/8/8/8/8 b - - 0 78')
   * chess.gameOver()
   * // -> true
   *
   * // checkmate
   * chess.load('rnb1kbnr/pppp1ppp/8/4p3/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 1 3')
   * chess.gameOver()
   * // -> true
   * ```
   */
  public gameOver(): boolean {
    return this.inCheckmate() || this.inDraw()
  }

  /**
   * Returns an 2D array representation of the current position. Empty squares
   * are represented by `null`.
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.board()
   * // -> [[{type: 'r', color: 'b'},
   *         {type: 'n', color: 'b'},
   *         {type: 'b', color: 'b'},
   *         {type: 'q', color: 'b'},
   *         {type: 'k', color: 'b'},
   *         {type: 'b', color: 'b'},
   *         {type: 'n', color: 'b'},
   *         {type: 'r', color: 'b'}],
   *         [...],
   *         [...],
   *         [...],
   *         [...],
   *         [...],
   *         [{type: 'r', color: 'w'},
   *          {type: 'n', color: 'w'},
   *          {type: 'b', color: 'w'},
   *          {type: 'q', color: 'w'},
   *          {type: 'k', color: 'w'},
   *          {type: 'b', color: 'w'},
   *          {type: 'n', color: 'w'},
   *          {type: 'r', color: 'w'}]]
   * ```
   */
  public board(): (BoardPiece | null)[][] {
    return getBoard(this.boardState.board)
  }

  /**
   * Returns the game in PGN format. Options is an optional parameter which may include
   * max width and/or a newline character settings.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * chess.header('White', 'Plunky', 'Black', 'Plinkie')
   * chess.move('e4')
   * chess.move('e5')
   * chess.move('Nc3')
   * chess.move('Nc6')
   *
   * chess.pgn({ width: 5, newline: '<br />' })
   * // -> '[White "Plunky"]<br />[Black "Plinkie"]<br /><br />1. e4 e5<br />2. Nc3 Nc6'
   * ```
   */
  public pgn(options: { newline?: string; width?: number } = {}): string {
    return getPgn(this._tree, this.header, options)
  }

  /**
   * Load the moves of a game stored in
   * [Portable Game Notation](http://en.wikipedia.org/wiki/Portable_Game_Notation).
   * `pgn` should be a string. Options is an optional `object` which may
   * contain a string `newline`.
   *
   * The `newline` is a string representation of a valid RegExp fragment and is
   * used to process the PGN. It defaults to `\r?\n`. Special characters should
   * not be pre-escaped, but any literal special characters should be escaped
   * as is normal for a RegExp. Keep in mind that backslashes in JavaScript
   * strings must themselves be escaped. Avoid using a `newline` that may occur
   * elsewhere in a PGN, such as `.` or `x`, as this will result in
   * behavior.
   *
   * The method will throw an error if the PGN was not parsed successfully.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * const pgn = [
   *     '[Event "Casual Game"]',
   *     '[Site "Berlin GER"]',
   *     '[Date "1852.??.??"]',
   *     '[EventDate "?"]',
   *     '[Round "?"]',
   *     '[Result "1-0"]',
   *     '[White "Adolf Anderssen"]',
   *     '[Black "Jean Dufresne"]',
   *     '[ECO "C52"]',
   *     '[WhiteElo "?"]',
   *     '[BlackElo "?"]',
   *     '[PlyCount "47"]',
   *     '',
   *     '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.b4 Bxb4 5.c3 Ba5 6.d4 exd4 7.O-O',
   *     'd3 8.Qb3 Qf6 9.e5 Qg6 10.Re1 Nge7 11.Ba3 b5 12.Qxb5 Rb8 13.Qa4',
   *     'Bb6 14.Nbd2 Bb7 15.Ne4 Qf5 16.Bxd3 Qh5 17.Nf6+ gxf6 18.exf6',
   *     'Rg8 19.Rad1 Qxf3 20.Rxe7+ Nxe7 21.Qxd7+ Kxd7 22.Bf5+ Ke8',
   *     '23.Bd7+ Kf8 24.Bxe7# 1-0'
   * ]
   *
   * chess.loadPgn(pgn.join('\n'))
   * // -> true
   *
   * chess.fen()
   * // -> 1r3kr1/pbpBBp1p/1b3P2/8/8/2P2q2/P4PPP/3R2K1 b - - 0 24
   *
   * chess.ascii()
   * // -> '  +------------------------+
   * //     8 | .  r  .  .  .  k  r  . |
   * //     7 | p  b  p  B  B  p  .  p |
   * //     6 | .  b  .  .  .  P  .  . |
   * //     5 | .  .  .  .  .  .  .  . |
   * //     4 | .  .  .  .  .  .  .  . |
   * //     3 | .  .  P  .  .  q  .  . |
   * //     2 | P  .  .  .  .  P  P  P |
   * //     1 | .  .  .  R  .  .  K  . |
   * //       +------------------------+
   * //         a  b  c  d  e  f  g  h'
   *
   * // Parse non-standard move formats and unusual line separators
   * const sloppyPgn = [
   *     '[Event "Wijk aan Zee (Netherlands)"]',
   *     '[Date "1971.01.26"]',
   *     '[Result "1-0"]',
   *     '[White "Tigran Vartanovich Petrosian"]',
   *     '[Black "Hans Ree"]',
   *     '[ECO "A29"]',
   *     '',
   *     '1. Pc2c4 Pe7e5', // non-standard
   *     '2. Nc3 Nf6',
   *     '3. Nf3 Nc6',
   *     '4. g2g3 Bb4', // non-standard
   *     '5. Nd5 Nxd5',
   *     '6. c4xd5 e5-e4', // non-standard
   *     '7. dxc6 exf3',
   *     '8. Qb3 1-0'
   * ].join('|')
   *
   * const options = {
   *     newline: '\\|', // Literal '|' character escaped
   * }
   *
   * chess.loadPgn(sloppyPgn)
   * // -> false
   *
   * chess.loadPgn(sloppyPgn, options)
   * // -> true
   *
   * chess.fen()
   * // -> 'r1bqk2r/pppp1ppp/2P5/8/1b6/1Q3pP1/PP1PPP1P/R1B1KB1R b KQkq - 1 8'
   * ```
   */
  public loadPgn(pgn: string, options: { newline?: string } = {}): void {
    const { tree, currentNode, header } = loadPgn(pgn, options)
    this._tree = tree
    this._currentNode = currentNode
    this.markChanged()
    this.header = header
    const variant = header.Variant?.toLowerCase()
    // Assign, don't set: a standard game loaded after a 960 one must clear the
    // flag. The position is the fallback for PGNs that omit the Variant tag.
    this._chess960 =
      variant === 'chess960' ||
      variant === 'fischerandom' ||
      isChess960State(tree.model.boardState)
  }

  /**
   * Returns a string containing an ASCII diagram of the current position.
   * @example
   * ```js
   * const chess = new Chess()
   *
   * // Make some moves
   * chess.move('e4')
   * chess.move('e5')
   * chess.move('f4')
   *
   * chess.ascii()
   * // -> '   +------------------------+
   * //      8 | r  n  b  q  k  b  n  r |
   * //      7 | p  p  p  p  .  p  p  p |
   * //      6 | .  .  .  .  .  .  .  . |
   * //      5 | .  .  .  .  p  .  .  . |
   * //      4 | .  .  .  .  P  P  .  . |
   * //      3 | .  .  .  .  .  .  .  . |
   * //      2 | P  P  P  P  .  .  P  P |
   * //      1 | R  N  B  Q  K  B  N  R |
   * //        +------------------------+
   * //          a  b  c  d  e  f  g  h'
   * ```
   */
  public ascii(newline_char = '\n'): string {
    return mapToAscii(boardToMap(this.boardState.board), newline_char)
  }

  /**
   * Returns the current side to move.
   *
   * @example
   * ```js
   * chess.load('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')
   * chess.turn()
   * // -> 'b'
   * ```
   */
  public turn(): Color {
    return this.boardState.turn
  }

  private findMoveChildNode(
    move: string | PartialMove,
    key?: number[] | string,
  ) {
    const node = this.getNode(key)
    if (node) {
      const parentState = this._chess960 ? node.model.boardState : undefined
      if (typeof move === 'string') {
        return node.children.find((child) => {
          const stored = child.model.move
          if (!stored) return false
          // The common case; only a miss pays to build the algebraic form for UCI.
          if (stored.san === move) return true
          const childMove = hexMoveToMove(stored)
          /* accept either castling encoding on input */
          return (
            moveToUci(childMove) === move ||
            (parentState !== undefined &&
              moveToUci(childMove, parentState, { chess960: true }) === move)
          )
        })
      }
      // Resolve the object form against this position before comparing. A bare
      // {from,to} is ambiguous in Chess960, and validateMove owns that
      // disambiguation; matching on it directly would let a castle and an
      // ordinary king move claim each other's node. SAN is unique per position.
      const resolved = validateMove(node.model.boardState, move)
      if (!resolved) return undefined
      const san = resolved.san ?? moveToSan(node.model.boardState, resolved)
      return node.children.find((child) => child.model.move?.san === san)
    }
  }

  /**
   * Finds a child node of the current position matching the given move.
   * Returns the child's path key if found, otherwise undefined.
   *
   * @param move - SAN string, UCI string, or PartialMove object
   */
  public findChild(move: string | PartialMove): string | undefined {
    return this.findMoveChildNode(move)?.pathKey
  }

  /**
   * Attempts to make a move on the board, returning a move object if the move was
   * legal, otherwise null. The .move function can be called two ways, by passing
   * a string in Standard Algebraic Notation (SAN):
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.move('e4')
   * // -> { color: 'w', from: 'e2', to: 'e4', flags: 'b', piece: 'p', san: 'e4' }
   *
   * chess.move('nf6') // SAN is case sensitive!!
   * // -> null
   *
   * chess.move('Nf6')
   * // -> { color: 'b', from: 'g8', to: 'f6', flags: 'n', piece: 'n', san: 'Nf6' }
   * ```
   *
   *
   * Or by passing .move() a move object (only the 'to', 'from', and when necessary
   * 'promotion', fields are needed):
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.move({ from: 'g2', to: 'g3' })
   * // -> { color: 'w', from: 'g2', to: 'g3', flags: 'n', piece: 'p', san: 'g3' }
   * ```
   *
   * An optional sloppy flag can be used to parse a variety of non-standard move
   * notations:
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * // various forms of Long Algebraic Notation
   * chess.move('e2e4', { sloppy: true })
   * // -> { color: 'w', from: 'e2', to: 'e4', flags: 'b', piece: 'p', san: 'e4' }
   * chess.move('e7-e5', { sloppy: true })
   * // -> { color: 'b', from: 'e7', to: 'e5', flags: 'b', piece: 'p', san: 'e5' }
   * chess.move('Pf2f4', { sloppy: true })
   * // -> { color: 'w', from: 'f2', to: 'f4', flags: 'b', piece: 'p', san: 'f4' }
   * chess.move('Pe5xf4', { sloppy: true })
   * // -> { color: 'b', from: 'e5', to: 'f4', flags: 'c', piece: 'p', captured: 'p', san: 'exf4' }
   *
   * // correctly parses incorrectly disambiguated moves
   * chess = new Chess(
   *     'r2qkbnr/ppp2ppp/2n5/1B2pQ2/4P3/8/PPP2PPP/RNB1K2R b KQkq - 3 7'
   * )
   *
   * chess.move('Nge7') // Ne7 is unambiguous because the knight on c6 is pinned
   * // -> null
   *
   * chess.move('Nge7', { sloppy: true })
   * // -> { color: 'b', from: 'g8', to: 'e7', flags: 'n', piece: 'n', san: 'Ne7' }
   * ```
   *
   * @param move - Case-sensitive SAN string or object, e.g. `'Nxb7'` or
   * `{ from: 'h7', to: 'h8', promotion: 'q' }`
   * @param options - Options to enable parsing of a variety of non-standard
   * move notations
   */
  public move(
    move: string | PartialMove,
    options: {
      asVariation?: boolean
      dry_run?: boolean
      strict?: boolean
    } = {},
  ): Move | null {
    const asVariation = options.asVariation ?? false

    const processMove = () => {
      const validMove = validateMove(this.boardState, move, options)
      if (!validMove) {
        return null
      }
      const prettyMove = hexToMove(this.boardState, validMove)
      if (!options.dry_run) {
        this.makeMove(validMove, asVariation)
      }
      return prettyMove
    }

    if (!asVariation) {
      const child = this.findMoveChildNode(move)
      // Walking into the child is how an already-known move gets made, so a
      // dry run falls through to processMove, which reports it without
      // making it.
      if (child && !options.dry_run) {
        this._currentNode = child
        return hexMoveToMove(child.model.move!)
      }
    }

    return processMove()
  }

  /**
   * Validates a sequence of moves, returning an array of move objects if the
   * moves are all legal, otherwise null.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.validateMoves(['e4', 'Nf6'])
   * // -> [{ color: 'w', from: 'e2', to: 'e4', flags: 'b', piece: 'p', san: 'e4' },
   *        { color: 'b', from: 'g8', to: 'f6', flags: 'n', piece: 'n', san: 'Nf6' }]
   *
   * chess.validateMoves(['e4, 'nf6']) // SAN is case sensitive!!
   * // -> null
   * ```
   *
   * @param moves - Array of case-sensitive SAN strings or objects, e.g. `'Nxb7'` or
   * `{ from: 'h7', to: 'h8', promotion: 'q' }`
   */
  public validateMoves(moves: string[] | PartialMove[]): Move[] | null {
    const validMoves: Move[] = []
    const boardState = cloneBoardState(this.boardState)
    for (const move of moves) {
      const validMove = validateMove(boardState, move)
      if (!validMove) {
        return null
      }
      validMoves.push(hexToMove(boardState, validMove))
      makeMove(boardState, validMove)
    }
    return validMoves
  }

  /**
   * Checks if a move results in a promotion.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.isPromotion('e4')
   * // -> false
   *
   * chess.load('8/2P2k2/8/8/8/5K2/8/8 w - - 0 1')
   * chess.isPromotion('c8')
   * // -> true
   * ```
   *
   * @param move - Case-sensitive SAN string or object, e.g. `'Nxb7'` or
   * `{ from: 'h7', to: 'h8' }`
   */
  public isPromotion(move: string | PartialMove): boolean {
    const validMove = validateMove(this.boardState, move, {
      matchPromotion: false,
    })
    if (!validMove) {
      return false
    }

    return !!(validMove.flags & BITS.PROMOTION)
  }

  /**
   * Takeback the last half-move, returning a move object if successful, otherwise null.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.fen()
   * // -> 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
   * chess.move('e4')
   * chess.fen()
   * // -> 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
   *
   * chess.undo()
   * // -> { color: 'w', from: 'e2', to: 'e4', flags: 'b', piece: 'p', san: 'e4' }
   * chess.fen()
   * // -> 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
   * chess.undo()
   * // -> null
   * ```
   */
  public undo(): Move | null {
    const move = this.undoMove()
    return move ? hexToMove(this.boardState, move) : null
  }

  /**
   * Undo all moves.
   */
  public undoAll(): Move[] {
    this._currentNode = this._tree
    return this.path.map(nodeMove).filter(isDefined)
  }

  /**
   * Redo mainline move.
   */
  public redo(): Move | null {
    if (this._currentNode.hasChildren) {
      this._currentNode = this._currentNode.children[0]
    }
    return nodeMove(this._currentNode)
  }

  /**
   * Redo all mainline moves.
   */
  public redoAll(): Move[] {
    while (this._currentNode.hasChildren) {
      this._currentNode = this._currentNode.children[0]
    }
    return this.path.map(nodeMove).filter(isDefined)
  }

  /**
   * Returns the color of the square ('light' or 'dark').
   *
   * @example
   * ```js
   * const chess = Chess()
   * chess.squareColor('h1')
   * // -> 'light'
   * chess.squareColor('a7')
   * // -> 'dark'
   * chess.squareColor('bogus square')
   * // -> null
   * ```
   */
  public squareColor(square: string): 'light' | 'dark' | null {
    if (isSquare(square)) {
      const sq_0x88 = SQUARES[square]
      return (rank(sq_0x88) + file(sq_0x88)) % 2 === 0 ? 'light' : 'dark'
    }

    return null
  }

  /**
   * Returns a list containing the moves of the current game.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * chess.move('e4')
   * chess.move('e5')
   * chess.move('f4')
   * chess.move('exf4')
   *
   * chess.history()
   * // -> ['e4', 'e5', 'f4', 'exf4']
   * ```
   */
  public history(options?: { verbose?: false }): string[]

  /**
   * Returns a list containing the moves of the current game.
   *
   * @example
   * ```js
   * const chess = new Chess()
   * chess.move('e4')
   * chess.move('e5')
   * chess.move('f4')
   * chess.move('exf4')
   *
   * chess.history({ verbose: true })
   * // -> [{ color: 'w', from: 'e2', to: 'e4', flags: 'b', piece: 'p', san: 'e4' },
   * //     { color: 'b', from: 'e7', to: 'e5', flags: 'b', piece: 'p', san: 'e5' },
   * //     { color: 'w', from: 'f2', to: 'f4', flags: 'b', piece: 'p', san: 'f4' },
   * //     { color: 'b', from: 'e5', to: 'f4', flags: 'c', piece: 'p', captured: 'p', san: 'exf4' }]
   * ```
   */
  public history(options: { verbose: true }): Move[]

  public history(options: { verbose?: boolean } = {}): string[] | Move[] {
    const { verbose = false } = options

    const moves = this.path.map((node) => node.model.move).filter(isDefined)

    if (verbose) {
      return moves.map(hexMoveToMove)
    }
    return moves.map((move) => move.san)
  }

  /**
   * Retrieve the comment if it exists.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 {giuoco piano} *")
   *
   * chess.getComment(
   *   'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
   * )
   * // -> "giuoco piano"
   *
   * chess.getComment(
   *   [0,0,0,0,0,0]
   * )
   * // -> "giuoco piano"*
   * ```
   *
   * @param key - FEN string or node indices, defaults to the current position
   */
  public getComment(key?: string | number[]): string | undefined {
    const node = this.getNode(key)
    return node?.model.comment
  }

  /**
   * Retrieve comments for all positions, keyed by FEN string.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.loadPgn("1. e4 e5 {king's pawn opening} 2. Nf3 Nc6 3. Bc4 Bc5 {giuoco piano} *")
   *
   * chess.getComments()
   * // -> {
   * //      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2": "king's pawn opening",
   * //      "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4": "giuoco piano"
   * //    }
   * ```
   *
   * @param key - Key by 'fen' or node 'indices'
   */
  public getComments(key: 'fen' | 'indices' = 'fen'): CommentMap {
    const comments: CommentMap = {}
    this._tree.breadth((node) => {
      const { comment } = node.model
      if (comment) {
        const k = key === 'fen' ? node.model.fen : node.indices.join(',')
        comments[k] = comment
      }
    })
    return comments
  }

  /**
   * Retrieve the starting comment (comment before the move) if it exists.
   *
   * @param key - FEN string or node indices, defaults to the current position
   */
  public getStartingComment(key?: string | number[]): string | undefined {
    const node = this.getNode(key)
    return node?.model.startingComment
  }

  /**
   * Set a starting comment (comment before the move) on a position.
   *
   * @param comment - Comment
   * @param key - FEN string or node indices, defaults to the current position
   */
  public setStartingComment(comment: string, key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node) return false

    const cleaned = this.cleanComment(comment)
    if (node.model.startingComment !== cleaned) {
      node.model.startingComment = cleaned
      this.markChanged()
    }
    return true
  }

  /**
   * Delete and return the starting comment for a position, if it exists.
   *
   * @param key - FEN string or node indices, defaults to the current position
   */
  public deleteStartingComment(key?: string | number[]): string | undefined {
    const node = this.getNode(key)
    if (!node) return

    const comment = node.model.startingComment
    if (comment === undefined) return
    delete node.model.startingComment
    this.markChanged()
    return comment
  }

  /**
   * Retrieve starting comments for all positions, keyed by FEN string or indices.
   *
   * @param key - Key by 'fen' or node 'indices'
   */
  public getStartingComments(key: 'fen' | 'indices' = 'fen'): CommentMap {
    const comments: CommentMap = {}
    this._tree.breadth((node) => {
      const { startingComment } = node.model
      if (startingComment) {
        const k = key === 'fen' ? node.model.fen : node.indices.join(',')
        comments[k] = startingComment
      }
    })
    return comments
  }

  /**
   * Comment on a position, if it exists.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.move("e4")
   * chess.setComment(
   *   "king's pawn opening",
   *   "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
   * )
   *
   * chess.pgn()
   * // -> "1. e4 {king's pawn opening}"
   * ```
   *
   * @param comment - Comment
   * @param key - FEN string or node indices, defaults to the current position
   */
  public setComment(comment: string, key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node) return false

    const cleaned = this.cleanComment(comment)
    if (node.model.comment !== cleaned) {
      node.model.comment = cleaned
      this.markChanged()
    }
    return true
  }

  /**
   * Delete and return the comment for a position, if it exists.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 {giuoco piano} *")
   *
   * chess.getComment()
   * // -> "giuoco piano"
   *
   * chess.deleteComment(
   *   "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
   * )
   * // -> "giuoco piano"
   *
   * chess.getComment()
   * // -> undefined
   * ```
   *
   * @param key - FEN string or node indices, defaults to the current position
   */
  public deleteComment(key?: string | number[]): string | undefined {
    const node = this.getNode(key)
    if (!node) return

    const comment = node.model.comment
    if (comment === undefined) return
    delete node.model.comment
    this.markChanged()
    return comment
  }

  /**
   * Delete comments for all positions.
   *
   * @example
   * ```js
   * const chess = new Chess()
   *
   * chess.loadPgn("1. e4 e5 {king's pawn opening} 2. Nf3 Nc6 3. Bc4 Bc5 {giuoco piano} *")
   *
   * chess.deleteComments()
   * chess.getComments()
   * // -> []
   * ```
   */
  public deleteComments(): void {
    let changed = false
    this._tree.breadth(({ model }) => {
      if (model.comment) {
        delete model.comment
        changed = true
      }
      if (model.startingComment) {
        delete model.startingComment
        changed = true
      }
    })
    if (changed) this.markChanged()
  }

  /**
   * Delete a node and its children from the tree. Cannot delete the root node.
   *
   * @param key - FEN string or node indices, defaults to the current position
   */
  public deleteNode(key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node || !node.parent) return false
    node.drop()
    this.markChanged()
    return true
  }

  public addNag(nag: Nag, key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node) return false

    node.model.nags = node.model.nags || []
    if (!node.model.nags.includes(nag)) {
      node.model.nags.push(nag)
      this.markChanged()
    }
    return true
  }

  public setNags(nags: Nag[], key?: string | number[]): boolean {
    const node = this.getNode(key)
    if (!node) return false

    const old = node.model.nags
    const same =
      old?.length === nags.length && nags.every((n, i) => n === old[i])
    if (!same) {
      node.model.nags = [...nags]
      this.markChanged()
    }
    return true
  }

  public getNags(key?: string | number[]): Nag[] | undefined {
    const node = this.getNode(key)
    if (!node) return

    // A copy: edits to it must not reach the game without a revision bump.
    return node.model.nags ? [...node.model.nags] : []
  }

  /**
   * Returns a object mapping FEN validation errors to error message.
   *
   * @example
   * ```js
   * chess.validateFen('2n1r3/p1k2pp1/B1p3b1/P7/5bP1/2N1B3/1P2KP2/2R5 b - - 4 25')
   * // -> {}
   *
   * chess.validateFen('4r3/8/X12XPk/1p6/pP2p1R1/P1B5/2P2K2/3r4 w - - 1 45')
   * // -> { 'INVALID_PIECE': '1st field (piece positions) is invalid [invalid piece].' }
   * ```
   * @param fen - FEN string
   * @param options - Validation options
   */
  public validateFen(
    fen: string,
    options?: { positionOnly?: boolean; legal?: boolean },
  ): Partial<Record<FenErrorType, string>> {
    return validateFen(fen, options)
  }

  /**
   * Checks if a square is attacked by any piece
   * @param square - Square to check
   * @param color - Color of the attacking pieces
   */
  public isAttacked(square: Square, color?: Color): boolean {
    return isAttacked(this.boardState, SQUARES[square], color)
  }

  /**
   * Checks if a square is attacking a target square.
   * @param square - Attacking square
   * @param targetSquare - Target square
   */
  public isAttacking(square: Square, targetSquare: Square): boolean {
    return isAttacking(this.boardState, SQUARES[square], SQUARES[targetSquare])
  }

  /**
   * Checks if a square is threatening a target square.
   * @param targetSquare - Square to check
   * @param square - Square of the attacking piece
   */
  public isThreatening(square: Square, targetSquare: Square): boolean {
    return isThreatening(
      this.boardState.board,
      SQUARES[square],
      SQUARES[targetSquare],
    )
  }

  /** @internal */
  public clone(): Chess {
    const clone = new Chess()
    clone._tree = this._tree.clone().map((node) => cloneNodeState(node.model))
    clone._currentNode =
      clone._tree.fetch(this._currentNode.indices) || clone._tree
    clone.header = { ...this.header }
    clone._chess960 = this._chess960
    clone.markChanged()
    return clone
  }

  /** @internal */
  public perft(depth: number): number {
    const state = cloneBoardState(this.boardState)
    return perftFn(state, depth)
  }

  /** @internal */
  protected getNode(key?: string | number[]): TreeNode<NodeModel> | null {
    if (key === undefined) return this._currentNode
    if (Array.isArray(key)) return this._tree.fetch(key)
    return this._tree.fetchByPathKey(key)
  }

  /** @internal */
  protected cleanComment(comment: string): string {
    return comment.replace(/\{/g, '[').replace(/\}/g, ']')
  }

  /**
   * Called when the initial board setup is changed with put() or remove().
   * modifies the SetUp and FEN properties of the header object.  if the FEN is
   * equal to the default position, the SetUp and FEN are deleted
   * the setup is only updated if moves haven't been made.
   *
   * @internal
   */
  protected updateSetup(): void {
    const fen = this._currentNode.model.fen
    if (!this._currentNode.isRoot) return

    if (fen !== DEFAULT_POSITION) {
      this.header['SetUp'] = '1'
      this.header['FEN'] = fen
    } else {
      delete this.header['SetUp']
      delete this.header['FEN']
    }

    if (this._chess960) {
      this.header['Variant'] = 'Chess960'
    } else if (this.header['Variant'] === 'Chess960') {
      // Only ours to clear: Variant is a general tag, so leave anyone else's.
      delete this.header['Variant']
    }
  }

  /** @internal */
  protected makeMove(move: HexMove, asVariation = false): void {
    // Before the board advances: san names the move from the position it is
    // made in.
    const stored = ensureSan(this.boardState, move)
    const boardState = cloneBoardState(this.boardState)
    makeMove(boardState, stored)
    const parent = this._currentNode
    const model = new NodeState({ boardState, move: stored })
    // If not a variation, insert at index 0 to make it the mainline
    // Otherwise append at end as a variation
    const insertIndex = asVariation ? undefined : 0
    this._currentNode = parent.addModel(model, insertIndex)
    this.markChanged()
  }

  /** @internal */
  protected undoMove(): HexMove | null {
    if (this._currentNode.isRoot) return null
    this._currentNode = this._currentNode.parent!
    return this._currentNode.model.move || null
  }

  /**
   * Promotes a variation by moving it up in the list of sibling nodes.
   */
  public promoteVariation(key?: number[] | string): void {
    const node = this.getNode(key)
    if (node && canPromote(node)) {
      node.parent!.swap(node.index, node.index - 1)
      this.markChanged()
    }
  }

  /**
   * Demotes a variation by moving it down in the list of sibling nodes.
   */
  public demoteVariation(key?: number[] | string): void {
    const node = this.getNode(key)
    if (node && canDemote(node)) {
      node.parent!.swap(node.index, node.index + 1)
      this.markChanged()
    }
  }

  /**
   * Deletes a variation from the tree. If the node has no siblings, it will
   * traverse up the tree to find the first ancestor with more than one child
   * and delete the path leading to it.
   */
  public deleteVariation(key?: number[]): void {
    const node = this.getNode(key)
    if (node) {
      let ancestor = node.parent
      let childLeadingToAncestor = node // Initialize with the current node

      // Find the first ancestor with more than one child and not null
      while (ancestor && ancestor.children.length <= 1) {
        childLeadingToAncestor = ancestor // Update the child leading to the ancestor
        ancestor = ancestor.parent
      }

      if (ancestor && ancestor.children.length > 1) {
        childLeadingToAncestor.drop()
        this.markChanged()
      }
    }
  }
  /**
   * Deletes all remaining moves from the given node.
   */
  public deleteRemainingMoves(key?: number[] | string): void {
    const node = this.getNode(key)
    // Iterated over a copy: drop() splices the array being walked, so forEach
    // would skip every second child and leave stray variations behind.
    if (node?.children.length) {
      ;[...node.children].forEach((child) => child.drop())
      this.markChanged()
    }
  }
}
