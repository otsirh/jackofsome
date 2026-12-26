/**
 * For every field that a person writes in. What is typed here belongs to a contract or a bank statement. A browser would
 * keep a longer text on the disk, and some send it away: Chrome to Google and Edge to Microsoft, to look at the spelling,
 * and Edge also to guess how the sentence goes on.
 */
export const STAYS_HERE = { autoComplete: 'off', spellCheck: false, writingsuggestions: 'false' } as const;
