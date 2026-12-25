// @generated from capabilities/capture/contract/page-variants.schema.json by npm run generate

/**
 * The same page in several states, each with a name. Each is opened as a new page. Only the clipboard and what the page saves on its server can reach the next one.
 */
export interface PageVariants {
  format: "page-variants";
  version: 1;
  /**
   * @minItems 1
   */
  variants: [Variant, ...Variant[]];
}
export interface Variant {
  /**
   * Goes into the names of its pictures: small letters, digits and hyphens. Each name is used once.
   */
  name: string;
  /**
   * Names with values that are added to the query of the page's address, such as turn=90&hide=hat,coat. Each name is used once and replaces a value of the same name. Nothing else is taken: no path, no # and no ? at the start. They arrive as URLSearchParams writes them, so a name alone gets a = and a comma becomes %2C. Left out, the address stays as it is.
   */
  address?: string;
}
