const messages = {
  unsupported: "This kind of file can't be opened. Save the score as a PDF and open that.",
  unreadable: "This file couldn't be read. Try again.",
  password: 'This PDF is locked with a password. Save a copy without it and try again.',
  damaged: "This file is damaged and can't be opened.",
  'no-music': 'No sheet music found in this file.',
};

// The message can be shown to people as it is.
export class ScoreError extends Error {
  constructor(code, cause) {
    super(messages[code], { cause });
    this.name = 'ScoreError';
    this.code = code;
  }
}
