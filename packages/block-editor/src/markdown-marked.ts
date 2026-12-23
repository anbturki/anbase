import {
  Marked,
  type MarkedExtension,
  type MarkedOptions,
  marked,
  type TokensList,
} from "marked";
import { EditorLexer } from "./markdown-lexer";

type MarkedApi = typeof marked;

// @tiptap/markdown calls `use` for every tokenizer it registers and, by
// default, on marked's global instance, which changes how every other marked
// user in the app parses. Its `marked` option takes the global's callable
// shape, so this wraps a private `Marked` the way marked builds its own global.
export function createIsolatedMarked(): MarkedApi {
  const instance = new Marked();
  const setOptions = (options: MarkedOptions): MarkedApi => {
    instance.setOptions(options);
    api.defaults = instance.defaults;
    return api;
  };
  const use = (...extensions: MarkedExtension[]): MarkedApi => {
    instance.use(...extensions);
    api.defaults = instance.defaults;
    return api;
  };
  function lexer<P, R>(src: string, options?: MarkedOptions<P, R>): TokensList {
    if (options === undefined) return instance.lexer(src);
    return marked.Lexer.lex(src, options);
  }
  const api: MarkedApi = Object.assign(instance.parse, {
    options: setOptions,
    setOptions,
    use,
    defaults: instance.defaults,
    getDefaults: marked.getDefaults,
    walkTokens: instance.walkTokens.bind(instance),
    parseInline: instance.parseInline,
    parse: marked,
    lexer,
    parser: marked.parser,
    Lexer: EditorLexer,
    Parser: marked.Parser,
    Renderer: marked.Renderer,
    TextRenderer: marked.TextRenderer,
    Tokenizer: marked.Tokenizer,
    Hooks: marked.Hooks,
  });
  // `parse` is the callable itself, as on marked's global; the global above
  // only fills the slot until the object exists.
  api.parse = api;
  return api;
}
