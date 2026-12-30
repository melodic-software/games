export const compareCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Values of a database that JSON cannot hold become text. */
export const toJson = (value) => {
  if (Buffer.isBuffer(value)) {
    return `0x${value.toString("hex")}`;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  return value;
};
