import { firstOrderLag, type LagState, settledAt } from "./first-order-lag.ts";
import { type Point, riseToClear, type SampleHeight } from "./line-of-sight.ts";

export interface Subject {
  readonly aimPoint: Point;
  readonly velocity: Point;
}

export interface FollowSettings {
  readonly distanceMeters: number;
  readonly heightMeters: number;
  readonly heading: { readonly rate: number; readonly fullRateSpeed: number };
  readonly lateralLag: { readonly rate: number; readonly limitMeters: number };
  readonly lookAhead: {
    readonly minimumMeters: number;
    readonly seconds: number;
    readonly maximumMeters: number;
  };
  readonly damping: { readonly positionRate: number; readonly targetRate: number };
  readonly lineOfSight: {
    readonly clearanceMeters: number;
    readonly sampleSpacingMeters: number;
    readonly maximumRiseMeters: number;
    readonly riseRate: number;
    readonly sinkRate: number;
  };
}

export interface CameraPose {
  readonly position: Point;
  readonly target: Point;
  readonly isOccluded: boolean;
}

export const startingFollow: FollowSettings = {
  distanceMeters: 7.5,
  heightMeters: 5.4,
  heading: { rate: 1.2, fullRateSpeed: 3 },
  lateralLag: { rate: 3.5, limitMeters: 2.2 },
  lookAhead: { minimumMeters: 5, seconds: 0.3, maximumMeters: 13 },
  damping: { positionRate: 16, targetRate: 9 },
  lineOfSight: {
    clearanceMeters: 1.3,
    sampleSpacingMeters: 0.5,
    maximumRiseMeters: 9,
    riseRate: 9,
    sinkRate: 1.6,
  },
};

type Direction = readonly [x: number, z: number];
type PointLag = readonly [x: LagState, y: LagState, z: LagState];

interface Motion {
  readonly trail: PointLag;
  readonly rise: number;
  readonly position: PointLag;
  readonly target: PointLag;
}

const settledPoint = ([x, y, z]: Point): PointLag => [settledAt(x), settledAt(y), settledAt(z)];
const outputOf = ([x, y, z]: PointLag): Point => [x.output, y.output, z.output];
const lagPoint = ([x, y, z]: PointLag, input: Point, rate: number, seconds: number): PointLag => [
  firstOrderLag(x, input[0], rate, seconds),
  firstOrderLag(y, input[1], rate, seconds),
  firstOrderLag(z, input[2], rate, seconds),
];

const softLimit = (value: number, limit: number): number =>
  limit === 0 ? 0 : limit * Math.tanh(value / limit);

const TOWARDS_MINUS_Z = Math.PI;

export class FollowCamera {
  readonly #settings: FollowSettings;
  #heading: number | undefined;
  #motion: Motion | undefined;

  constructor(settings: FollowSettings) {
    this.#settings = settings;
  }

  follow(subject: Subject, heightAt: SampleHeight, seconds: number): CameraPose {
    const { damping, lineOfSight } = this.#settings;
    const { clearanceMeters, sampleSpacingMeters, maximumRiseMeters } = lineOfSight;
    const { aimPoint } = subject;
    const before = this.#motion;
    const heading = this.#turnedHeading(subject.velocity, seconds);
    const forward: Direction = [Math.sin(heading), Math.cos(heading)];

    const trail = before
      ? lagPoint(before.trail, aimPoint, this.#settings.lateralLag.rate, seconds)
      : settledPoint(aimPoint);
    const [x, y, z] = this.#positionBehind(aimPoint, forward, outputOf(trail));
    const wantedRise = Math.min(
      maximumRiseMeters,
      riseToClear({
        from: [x, y, z],
        to: aimPoint,
        heightAt,
        clearanceMeters,
        sampleSpacingMeters,
      }),
    );
    const rise = before ? this.#easedRise(before.rise, wantedRise, seconds) : wantedRise;
    const raised: Point = [x, y + rise, z];
    const position = before
      ? lagPoint(before.position, raised, damping.positionRate, seconds)
      : settledPoint(raised);
    const aboveGround = this.#liftOffGround(position, heightAt);
    const targetAhead = this.#targetAhead(subject, forward);
    const target = before
      ? lagPoint(before.target, targetAhead, damping.targetRate, seconds)
      : settledPoint(targetAhead);

    this.#heading = heading;
    this.#motion = { trail, rise, position: aboveGround, target };
    const from = outputOf(aboveGround);
    const missingRise = riseToClear({
      from,
      to: aimPoint,
      heightAt,
      clearanceMeters: 0,
      sampleSpacingMeters,
    });
    return { position: from, target: outputOf(target), isOccluded: missingRise > 0 };
  }

  cut(facing?: Point): void {
    this.#heading = facing && Math.atan2(facing[0], facing[2]);
    this.#motion = undefined;
  }

  #turnedHeading([vx, , vz]: Point, seconds: number): number {
    const { rate, fullRateSpeed } = this.#settings.heading;
    const speed = Math.hypot(vx, vz);
    const course = Math.atan2(vx, vz);
    const heading = this.#heading ?? (speed === 0 ? TOWARDS_MINUS_Z : course);
    const turn = course - heading;
    const shortestTurn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const effectiveRate = speed === 0 ? 0 : rate * Math.min(1, speed / fullRateSpeed);
    return heading + shortestTurn * (1 - Math.exp(-effectiveRate * seconds));
  }

  #positionBehind([x, y, z]: Point, [forwardX, forwardZ]: Direction, trail: Point): Point {
    const { distanceMeters, heightMeters, lateralLag } = this.#settings;
    const lateral = (trail[2] - z) * forwardX - (trail[0] - x) * forwardZ;
    const lag = softLimit(lateral, lateralLag.limitMeters);
    return [
      x - forwardX * distanceMeters - forwardZ * lag,
      y + heightMeters,
      z - forwardZ * distanceMeters + forwardX * lag,
    ];
  }

  #targetAhead({ aimPoint: [x, y, z], velocity }: Subject, [forwardX, forwardZ]: Direction): Point {
    const { minimumMeters, seconds, maximumMeters } = this.#settings.lookAhead;
    const speed = Math.hypot(velocity[0], velocity[2]);
    const lead = Math.min(maximumMeters, minimumMeters + speed * seconds);
    return [x + forwardX * lead, y, z + forwardZ * lead];
  }

  #easedRise(rise: number, wanted: number, seconds: number): number {
    const { riseRate, sinkRate } = this.#settings.lineOfSight;
    const rate = wanted > rise ? riseRate : sinkRate;
    return wanted + (rise - wanted) * Math.exp(-rate * seconds);
  }

  #liftOffGround([x, y, z]: PointLag, heightAt: SampleHeight): PointLag {
    const lowest = heightAt(x.output, z.output) + this.#settings.lineOfSight.clearanceMeters;
    return [x, { input: y.input, output: Math.max(y.output, lowest) }, z];
  }
}
