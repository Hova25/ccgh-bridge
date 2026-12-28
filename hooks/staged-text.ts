const markdown = /\.md$/i;

// The only files a commit may record without the repository's checks: Markdown, and what ccgh keeps
// in its content directory, which has a validation of its own. Anything else may decide what a check
// answers, a file nobody thought of included.
export const isText = ({ file, content }: { file: string; content: string }): boolean =>
  markdown.test(file) || file.startsWith(`${content}/`);
