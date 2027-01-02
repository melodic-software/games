// @generated from tools/image-generation/schemas/image-ranking-tally.schema.json by npm run generate

/**
 * Rankings of one person added up, by kind of picture and by generator.
 */
export interface ImageRankingTally {
  format: "image-ranking-tally";
  version: 3;
  /**
   * Whose rankings were counted.
   */
  by: string;
  /**
   * How many were done.
   */
  rankings: number;
  /**
   * The most liked kind first: most favorites, then fewest rejected.
   */
  kinds: {
    /**
     * Kind of picture, as the briefs name it.
     */
    kind: string;
    rankings: number;
    /**
     * Pictures, by any generator.
     */
    shown: number;
    favorites: number;
    rejected: number;
    generators: Score[];
  }[];
  /**
   * The best generator first: most first places, then most second places and so on, then fewest rejected.
   */
  generators: Score[];
}
interface Score {
  generator: string;
  shown: number;
  /**
   * How many of its pictures were kept in sets where no other generator took part. They get no place, because a generator cannot win against itself.
   */
  alone: number;
  /**
   * How often it came first, second, third and so on.
   */
  places: number[];
  rejected: number;
  favorites: number;
}
