package app.kemo.mesh

/**
 * Games inside a chat. The text of the message is the whole game as this phone sees it.
 * XO: my mark, then 9 squares. Four in a row: "4", my mark, then 42 squares from the top row.
 * Rock paper scissors: "R", my choice, their choice. X always starts. Chess is described below.
 */
object Game {
    private const val EMPTY = '-'
    private val XO = listOf("012", "345", "678", "036", "147", "258", "048", "246").map { l -> l.map { it - '0' } }
    private val FOUR = buildList {
        for (r in 0 until 6) for (c in 0 until 7) for ((dr, dc) in listOf(0 to 1, 1 to 0, 1 to 1, 1 to -1))
            if (r + 3 * dr < 6 && c + 3 * dc in 0..6) add((0..3).map { (r + it * dr) * 7 + c + it * dc })
    }

    fun start(kind: String, mine: Boolean): String? {
        val mark = if (mine) "X" else "O"
        return when (kind) {
            "xo" -> mark + "-".repeat(9)
            "c4" -> "4" + mark + "-".repeat(42)
            "rps" -> "R--"
            "chess" -> Chess.start(mark[0])
            else -> null
        }
    }

    /** The new text after a move by me or by the friend, or null when it may not be made. [i] is a square, a column or a choice. */
    fun move(text: String, byMe: Boolean, i: Int): String? = when {
        text.length == Chess.SIZE && text[0] == 'H' -> Chess.move(text, byMe, i)
        text.length == 3 && text[0] == 'R' -> {
            val at = if (byMe) 1 else 2
            if (i !in 0..2 || text[at] != EMPTY) null else text.substring(0, at) + "rps"[i] + text.substring(at + 1)
        }
        text.length == 10 -> place(text, 1, byMe, XO) { b -> i.takeIf { it in 0..8 && b[it] == EMPTY } }
        text.length == 44 && text[0] == '4' -> place(text, 2, byMe, FOUR) { b -> if (i !in 0..6) null else (5 downTo 0).map { it * 7 + i }.firstOrNull { b[it] == EMPTY } }
        else -> null
    }

    private fun place(text: String, head: Int, byMe: Boolean, lines: List<List<Int>>, square: (String) -> Int?): String? {
        val b = text.substring(head)
        val mine = text[head - 1]
        val mark = if (byMe) mine else if (mine == 'X') 'O' else 'X'
        val turn = if (b.count { it == 'X' } == b.count { it == 'O' }) 'X' else 'O'
        if (mark != turn || lines.any { l -> b[l[0]] != EMPTY && l.all { b[it] == b[l[0]] } }) return null
        val at = square(b) ?: return null
        return text.substring(0, head) + b.substring(0, at) + mark + b.substring(at + 1)
    }
}

/**
 * Chess. The text is "H", my colour (X is white), whose turn, four castling rights, the en passant square,
 * the state ('-' playing, 'k' check, 'w' or 'b' won, 'd' draw) and 64 squares from black's back row.
 * A move is from * 64 + to. A pawn that reaches the end becomes a queen.
 */
object Chess {
    const val SIZE = 74
    private const val BOARD = "rnbqkbnrpppppppp--------------------------------PPPPPPPPRNBQKBNR"
    fun start(mine: Char) = "H${mine}XKQkq--" + "-" + BOARD

    private class Pos(val b: CharArray, val white: Boolean, val castle: String, val ep: Int)

    private val KNIGHT = listOf(-2 to -1, -2 to 1, -1 to -2, -1 to 2, 1 to -2, 1 to 2, 2 to -1, 2 to 1)
    private val STRAIGHT = listOf(-1 to 0, 1 to 0, 0 to -1, 0 to 1)
    private val SLANT = listOf(-1 to -1, -1 to 1, 1 to -1, 1 to 1)

    private fun own(p: Char, white: Boolean) = p != '-' && p.isUpperCase() == white
    private fun at(sq: Int, dr: Int, dc: Int): Int? { val r = sq / 8 + dr; val c = sq % 8 + dc; return if (r in 0..7 && c in 0..7) r * 8 + c else null }

    private fun attacked(b: CharArray, sq: Int, byWhite: Boolean): Boolean {
        fun piece(x: Char) = if (byWhite) x.uppercaseChar() else x
        val pawnRow = if (byWhite) 1 else -1
        if (listOf(-1, 1).any { d -> at(sq, pawnRow, d)?.let { b[it] == piece('p') } == true }) return true
        if (KNIGHT.any { (r, c) -> at(sq, r, c)?.let { b[it] == piece('n') } == true }) return true
        if ((STRAIGHT + SLANT).any { (r, c) -> at(sq, r, c)?.let { b[it] == piece('k') } == true }) return true
        for ((dirs, kind) in listOf(STRAIGHT to 'r', SLANT to 'b')) for ((r, c) in dirs) {
            var x = at(sq, r, c)
            while (x != null && b[x] == '-') x = at(x, r, c)
            if (x != null && (b[x] == piece(kind) || b[x] == piece('q'))) return true
        }
        return false
    }

    private fun inCheck(b: CharArray, white: Boolean): Boolean {
        val k = b.indexOf(if (white) 'K' else 'k')
        return k >= 0 && attacked(b, k, !white)
    }

    private fun targets(p: Pos, from: Int): List<Int> {
        val out = ArrayList<Int>()
        val kind = p.b[from].lowercaseChar()
        fun free(x: Int?) = x != null && !own(p.b[x], p.white)
        fun slide(dirs: List<Pair<Int, Int>>) {
            for ((r, c) in dirs) {
                var x = at(from, r, c)
                while (x != null && !own(p.b[x], p.white)) { out += x; if (p.b[x] != '-') break; x = at(x, r, c) }
            }
        }
        when (kind) {
            'p' -> {
                val d = if (p.white) -1 else 1
                val one = at(from, d, 0)
                if (one != null && p.b[one] == '-') {
                    out += one
                    val two = at(from, 2 * d, 0)
                    if (from / 8 == (if (p.white) 6 else 1) && two != null && p.b[two] == '-') out += two
                }
                for (c in listOf(-1, 1)) at(from, d, c)?.let { if (own(p.b[it], !p.white) || it == p.ep) out += it }
            }
            'n' -> for ((r, c) in KNIGHT) at(from, r, c).let { if (free(it)) out += it!! }
            'b' -> slide(SLANT)
            'r' -> slide(STRAIGHT)
            'q' -> slide(STRAIGHT + SLANT)
            'k' -> {
                for ((r, c) in STRAIGHT + SLANT) at(from, r, c).let { if (free(it)) out += it!! }
                val home = if (p.white) 60 else 4
                val rook = if (p.white) 'R' else 'r'
                if (from == home && !inCheck(p.b, p.white)) {
                    if ((if (p.white) 'K' else 'k') in p.castle && p.b[home + 3] == rook && p.b[home + 1] == '-' && p.b[home + 2] == '-' && !attacked(p.b, home + 1, !p.white)) out += home + 2
                    if ((if (p.white) 'Q' else 'q') in p.castle && p.b[home - 4] == rook && (1..3).all { p.b[home - it] == '-' } && !attacked(p.b, home - 1, !p.white)) out += home - 2
                }
            }
        }
        return out.filter { !inCheck(apply(p, from, it).b, p.white) }
    }

    private fun apply(p: Pos, from: Int, to: Int): Pos {
        val b = p.b.copyOf()
        val piece = b[from]
        val pawn = piece.lowercaseChar() == 'p'
        if (pawn && to == p.ep) b[from / 8 * 8 + to % 8] = '-'
        b[to] = piece
        b[from] = '-'
        if (pawn && (to / 8 == 0 || to / 8 == 7)) b[to] = if (p.white) 'Q' else 'q'
        if (piece.lowercaseChar() == 'k' && to - from == 2) { b[to - 1] = b[to + 1]; b[to + 1] = '-' }
        if (piece.lowercaseChar() == 'k' && from - to == 2) { b[to + 1] = b[to - 2]; b[to - 2] = '-' }
        var castle = p.castle
        for (sq in listOf(from, to)) castle = when (sq) {
            60 -> castle.replace('K', '-').replace('Q', '-'); 4 -> castle.replace('k', '-').replace('q', '-')
            63 -> castle.replace('K', '-'); 56 -> castle.replace('Q', '-'); 7 -> castle.replace('k', '-'); 0 -> castle.replace('q', '-')
            else -> castle
        }
        return Pos(b, !p.white, castle, if (pawn && kotlin.math.abs(to - from) == 16) (to + from) / 2 else -1)
    }

    fun move(text: String, byMe: Boolean, i: Int): String? {
        if (text.length != SIZE || i !in 0 until 4096 || text[9] !in "-k") return null
        val mine = text[1]
        val mark = if (byMe) mine else if (mine == 'X') 'O' else 'X'
        if (mark != text[2]) return null
        val pos = Pos(text.substring(10).toCharArray(), mark == 'X', text.substring(3, 7), text.substring(7, 9).toIntOrNull() ?: -1)
        val from = i / 64
        val to = i % 64
        if (!own(pos.b[from], pos.white) || to !in targets(pos, from)) return null
        val next = apply(pos, from, to)
        val stuck = (0..63).none { own(next.b[it], next.white) && targets(next, it).isNotEmpty() }
        val check = inCheck(next.b, next.white)
        val state = when {
            stuck && check -> if (pos.white) 'w' else 'b'
            stuck || next.b.all { it == '-' || it.lowercaseChar() == 'k' } -> 'd'
            check -> 'k'
            else -> '-'
        }
        val ep = if (next.ep < 0) "--" else next.ep.toString().padStart(2, '0')
        return "H$mine${if (next.white) 'X' else 'O'}${next.castle}$ep$state${String(next.b)}"
    }
}
