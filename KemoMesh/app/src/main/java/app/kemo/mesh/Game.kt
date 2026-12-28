package app.kemo.mesh

/**
 * Games inside a chat. The text of the message is the whole game as this phone sees it.
 * XO: my mark, then 9 squares. Four in a row: "4", my mark, then 42 squares from the top row.
 * Rock paper scissors: "R", my choice, their choice. X always starts.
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
            else -> null
        }
    }

    /** The new text after a move by me or by the friend, or null when it may not be made. [i] is a square, a column or a choice. */
    fun move(text: String, byMe: Boolean, i: Int): String? = when {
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
