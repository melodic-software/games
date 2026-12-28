// @generated from tools/image-generation/schemas/image-ranking-tally.schema.json by npm run generate

/**
 * Rankings of one person added up, by kind of picture and by maker.
 */
export interface ImageRankingTally {
  format: "image-ranking-tally";
  version: 2;
  /**
   * Whose rankings were counted.
   */
  by: string;
  /**
   * How many were done.
   */
  rankings: number;
  /**
   * The most liked kind first: most favorites, then fewest refused.
   */
  kinds: {
    /**
     * Kind of picture, as the briefs name it.
     */
    kind: string;
    rankings: number;
    /**
     * Pictures, by any maker.
     */
    shown: number;
    favorites: number;
    refused: number;
    makers: Score[];
  }[];
  /**
   * The best maker first: most first places, then most second places and so on, then fewest refused.
   */
  makers: Score[];
}
interface Score {
  maker: string;
  shown: number;
  /**
   * How many of its pictures were kept in sets where no other maker took part. They get no place, because a maker cannot win against itself.
   */
  alone: number;
  /**
   * How often it came first, second, third and so on.
   */
  places: number[];
  refused: number;
  favorites: number;
}
