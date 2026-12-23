/** A resource or field name as typed: camelCase, starting with a lowercase letter. */
export const CAMEL_NAME = /^[a-z][a-zA-Z0-9]{0,39}$/;

/** A Postgres column as typed in an answer: snake_case. */
export const SNAKE_NAME_SOURCE = "[a-z][a-z0-9_]{0,62}";

/** Postgres keeps 63 bytes of an identifier (NAMEDATALEN - 1); a longer one is cut silently. */
export const POSTGRES_IDENTIFIER_MAX = 63;

function words(camel: string): string[] {
  return camel.split(/(?=[A-Z])/).map((word) => word.toLowerCase());
}

export function snakeCase(camel: string): string {
  return words(camel).join("_");
}

export function kebabCase(camel: string): string {
  return words(camel).join("-");
}

export function pascalCase(camel: string): string {
  return `${camel.charAt(0).toUpperCase()}${camel.slice(1)}`;
}

export function camelFromSnake(snake: string): string {
  return snake.replace(/_([a-z0-9])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
}

/** Every name the generated files use, derived once from the resource name and its plural. */
export interface ResourceNames {
  /** `blogPost` */
  readonly camel: string;
  /** `blog_post`: the service name and the `blog_post_not_found` code. */
  readonly snake: string;
  /** `blog-post`: the file and directory names. */
  readonly kebab: string;
  /** `BlogPost`: the row type. */
  readonly pascal: string;
  /** `blogPosts`: the table's export. */
  readonly pluralCamel: string;
  /** `blog_posts`: the table in Postgres. */
  readonly table: string;
}

export function resourceNames(name: string, plural: string): ResourceNames {
  return {
    camel: name,
    snake: snakeCase(name),
    kebab: kebabCase(name),
    pascal: pascalCase(name),
    pluralCamel: plural,
    table: snakeCase(plural),
  };
}
