// @generated from tools/design-options/schemas/design-round.schema.json by npm run generate

type Share = number;
type Id = string;

/**
 * One round of questions about how something should look, move or sound. A game brings this file and its pictures. The page that asks is made from it.
 */
export interface DesignRound {
  $schema?: string;
  format: "design-round";
  version: 1;
  /**
   * Names the file with the answers. Another round needs another id.
   */
  id: string;
  /**
   * The person reads it first, such as: Frog Hop, round 1.
   */
  title: string;
  /**
   * Folder for the answers, from the folder of this file. It is made when it is needed.
   */
  answers: string;
  /**
   * What the person does here, in one line under the title, such as: Say Yes, Almost or No to each kind of water. Several can get a Yes.
   */
  purpose?: string;
  /**
   * What the person must know before the first question, one sentence or two each. What is only a drawing, what is not finished, what does not count.
   *
   * @maxItems 5
   */
  before?:
    | []
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string];
  /**
   * What is good to know but not needed to begin. The page shows it when somebody asks for more.
   *
   * @maxItems 5
   */
  more?:
    | []
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string];
  /**
   * The person compares without knowing which option is which, and sees the names only after finishing the round. The page calls the options A, B, C in an order drawn at random. Every question needs two options or more. There can be no game and no option with isToday, because each of them can show which option it is. Pictures need ImageMagick 7. Once something was answered, the questions and the options are fixed: a change needs another id. Keep what tells the options apart out of the title, the questions and the moments, and out of the pictures and the pages. A page is sent as it is, so this includes its title, its source and its comments. The round does not open if a page contains the name of its option, or its own file name without the ending. Keep it out of purpose, before and more too: the person reads them before the first question.
   */
  isBlind?: true;
  crop?: Piece;
  game?: Game;
  /**
   * @minItems 1
   */
  questions: [Question, ...Question[]];
  notes?: Notes;
}
/**
 * The part of every picture that the page shows, when the rest must not be judged. A picture can have a part of its own. Not for a round with a page or a film among its shows.
 */
export interface Piece {
  left: Share;
  top: Share;
  width: number;
  height: number;
}
/**
 * The running game beside the pictures. It must answer design-round-message/1. Left out, the round has pictures, films and sounds only.
 */
export interface Game {
  name: string;
  /**
   * Where the game answers on this computer. {port} is the free port that the command of serve gets.
   */
  address: string;
  /**
   * The command that starts the server of the game, as for --serve of capture. It is stopped again with the page. Left out, the game must run already.
   */
  serve?: string;
  /**
   * Where that command runs. Left out, the current folder.
   */
  folder?: string;
  /**
   * @deprecated
   * How older rounds name the command and its folder. They open as before. Write serve and folder instead.
   */
  start?: {
    /**
     * The program and its words, one by one.
     *
     * @minItems 1
     */
    run: [string, ...string[]];
    folder?: string;
  };
  /**
   * The keys of the game, for the list of keys. The numbers and Esc belong to the page, also while the game is played.
   */
  keys?: { shown: string; does: string }[];
  /**
   * What the page can press for the person while the game is played, such as starting again.
   *
   * @maxItems 3
   */
  commands?: [] | [Command] | [Command, Command] | [Command, Command, Command];
}
interface Command {
  /**
   * The game gets this word.
   */
  id: string;
  words: string;
  /**
   * The same key in the game.
   */
  key?: string;
}
export interface Question {
  id: Id;
  /**
   * What is asked, in one line.
   */
  question: string;
  /**
   * The same for one option, so that Yes, Almost and No answer it, such as: Should the water look like this?
   */
  asks: string;
  /**
   * Where to look, and what is the same in every option.
   */
  moment?: string;
  /**
   * What stands above the running game in the place of moment: who the person is there, how to steer, and to what end. Better one line than two.
   */
  whilePlaying?: string;
  /**
   * The moment at which the game begins for this question, in a word that the game knows.
   */
  startsAt?: string;
  closeUp?: Piece1;
  /**
   * When every option is shown at more than one moment. The person changes between them.
   *
   * @minItems 2
   * @maxItems 3
   */
  moments?: [Moment, Moment] | [Moment, Moment, Moment];
  /**
   * Each has a number key, so there are nine at most.
   *
   * @minItems 1
   * @maxItems 9
   */
  options:
    | [Option]
    | [Option, Option]
    | [Option, Option, Option]
    | [Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option]
    | [Option, Option, Option, Option, Option, Option, Option, Option, Option];
  notes?: Notes;
}
/**
 * The part of the pictures that the question is about. Small pictures show only this, and one key comes closer to it. Not for a question with a page among its shows.
 */
interface Piece1 {
  left: Share;
  top: Share;
  width: number;
  height: number;
}
interface Moment {
  id: Id;
  name: string;
}
export interface Option {
  id: Id;
  name: string;
  /**
   * What it is and how to recognize it.
   */
  about: string;
  /**
   * What to say in its place at one of the moments of the question, when other things are seen there. The key is the id of the moment.
   */
  aboutAt?: { [k: string]: string };
  /**
   * What could go wrong with it, said before anybody chooses.
   */
  doubt?: string;
  /**
   * How it is now. Nobody is asked whether to choose it, and one key shows it in the place of another.
   */
  isToday?: true;
  /**
   * What the game is told to show this option. Any JSON value that the game knows. Left out, the option cannot be played.
   */
  variant?: { [k: string]: unknown };
  /**
   * The first three of one moment are seen, the first one first.
   *
   * @minItems 1
   * @maxItems 9
   */
  shows:
    | [Show]
    | [Show, Show]
    | [Show, Show, Show]
    | [Show, Show, Show, Show]
    | [Show, Show, Show, Show, Show]
    | [Show, Show, Show, Show, Show, Show]
    | [Show, Show, Show, Show, Show, Show, Show]
    | [Show, Show, Show, Show, Show, Show, Show, Show]
    | [Show, Show, Show, Show, Show, Show, Show, Show, Show];
  notes?: Notes;
}
export interface Show {
  /**
   * What the person reads on it, such as: Drawn, the goal.
   */
  name: string;
  /**
   * A picture, a film, a sound, or a whole page. A page is one .html file with everything inside it: styles, scripts, and pictures, fonts and sounds as data. It is for a design that has to be scrolled or used before it can be judged. In its frame, localStorage, cookies, forms and confirm() do not work, so a page has to do without them. Not for a round with a game. Show only pages that your own agents wrote: the frame guards against mistakes, not against an attacker. Enlarged, a page gets every key that is pressed in it. The Back button above it leads out by mouse, and Esc does while the focus is outside the page. Tested in Chromium and Firefox: a page reads nothing of this tool, keeps nothing in the browser and loads no outside file. In Chromium, a page that hangs cannot block the tool. Firefox can be blocked by a page that floods it with messages, and there a page can still connect to an outside address.
   */
  file: string;
  /**
   * One of the moments of the question. Left out, it is seen at every moment.
   */
  moment?: string;
  /**
   * Taken from the running game. The key that starts the game stands on it.
   */
  isLive?: true;
  /**
   * A film that can be heard.
   */
  hasSound?: true;
  crop?: Piece2;
}
/**
 * In shares of the whole picture, from 0 to 1.
 */
interface Piece2 {
  left: Share;
  top: Share;
  width: number;
  height: number;
}
/**
 * Anything for the people and agents who build it. Never shown.
 */
interface Notes {
  [k: string]: unknown;
}
