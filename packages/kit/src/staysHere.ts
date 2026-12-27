/**
 * For every field that a person writes in. What is typed here belongs to a contract or a bank statement. A browser would
 * keep a longer text on the disk, and some send it away: Chrome to Google and Edge to Microsoft, to look at the spelling,
 * and Edge also to guess how the sentence goes on.
 *
 * A field for words also leaves out `type="text"`, which it has anyway. When Safari translates a page, it takes what a script
 * has put into a field that says so for a text of the page, and shows it in the other language.
 */
export const STAYS_HERE = { autoComplete: 'off', spellCheck: false, writingsuggestions: 'false' } as const;
