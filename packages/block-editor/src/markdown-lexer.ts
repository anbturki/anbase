import { Lexer, type Token, type TokensList } from "marked";
import { rewriteTokens, softBreaksToSpaces } from "./markdown-tokens";

// @tiptap/markdown turns marked's tokens into nodes in private methods, so
// its input is corrected here: every inline run, including the ones it
// tokenizes itself, and the finished token tree.
export class EditorLexer<
  ParserOutput = string,
  RendererOutput = string,
> extends Lexer<ParserOutput, RendererOutput> {
  override inlineTokens(src: string, tokens?: Token[]): Token[] {
    const inline = super.inlineTokens(src, tokens);
    softBreaksToSpaces(inline);
    return inline;
  }

  override lex(src: string): TokensList {
    const tokens = super.lex(src);
    rewriteTokens(tokens);
    return tokens;
  }
}
