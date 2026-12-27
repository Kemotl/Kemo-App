package app.kemo.mesh

/** XO inside a chat. The text of the message is my mark followed by the nine squares. */
object Game {
    private val LINES = listOf("012", "345", "678", "036", "147", "258", "048", "246")

    /** The new text after [mark] takes square [i], or null when it may not. */
    fun move(text: String, mark: Char, i: Int): String? {
        if (text.length != 10 || i !in 0..8) return null
        val b = text.substring(1)
        val turn = if (b.count { it == 'X' } == b.count { it == 'O' }) 'X' else 'O'
        if (mark != turn || b[i] != '-' || LINES.any { l -> b[l[0] - '0'] != '-' && l.all { b[it - '0'] == b[l[0] - '0'] } }) return null
        return text[0] + b.substring(0, i) + mark + b.substring(i + 1)
    }
}
