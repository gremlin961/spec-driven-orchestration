function normalizeSegments(pattern: string): string[] {
  let normalized = pattern.trim().replace(/\\/g, "/");
  normalized = normalized.replace(/\/+/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.replace(/\/+$/, "");
  }
  if (normalized.length === 0 || normalized === ".") {
    return [];
  }
  return normalized.split("/").filter((segment) => segment.length > 0);
}

function compressStarRuns(segment: string): string[] {
  const chars: string[] = [];
  for (const char of segment) {
    if (char === "*" && chars[chars.length - 1] === "*") {
      continue;
    }
    chars.push(char);
  }
  return chars;
}

function segmentsPotentiallyOverlap(segmentA: string, segmentB: string): boolean {
  const a = compressStarRuns(segmentA);
  const b = compressStarRuns(segmentB);
  const memo = new Map<string, boolean>();

  const allStars = (chars: readonly string[], from: number): boolean => {
    for (let index = from; index < chars.length; index++) {
      if (chars[index] !== "*") {
        return false;
      }
    }
    return true;
  };

  const dp = (i: number, j: number): boolean => {
    const key = `${i},${j}`;
    const cached = memo.get(key);
    if (cached !== undefined) {
      return cached;
    }

    let result: boolean;
    if (i === a.length && j === b.length) {
      result = true;
    } else if (i === a.length) {
      result = allStars(b, j);
    } else if (j === b.length) {
      result = allStars(a, i);
    } else {
      const charA = a[i]!;
      const charB = b[j]!;
      if (charA === "*" && charB === "*") {
        result = dp(i + 1, j) || dp(i, j + 1);
      } else if (charA === "*") {
        // A's '*' matches empty, or consumes one character accepted by B.
        result = dp(i + 1, j) || dp(i, j + 1);
      } else if (charB === "*") {
        // B's '*' matches empty, or consumes one character accepted by A.
        result = dp(i, j + 1) || dp(i + 1, j);
      } else if (charA === "?" || charB === "?" || charA === charB) {
        result = dp(i + 1, j + 1);
      } else {
        result = false;
      }
    }

    memo.set(key, result);
    return result;
  };

  return dp(0, 0);
}

export function globsPotentiallyOverlap(patternA: string, patternB: string): boolean {
  const a = normalizeSegments(patternA);
  const b = normalizeSegments(patternB);

  if (a.length === 0 || b.length === 0) {
    return a.length === 0 && b.length === 0;
  }

  const lenA = a.length;
  const lenB = b.length;
  const width = lenB + 1;
  const visited = new Set<number>([0]);
  const queue: Array<{ i: number; j: number }> = [{ i: 0, j: 0 }];
  let head = 0;

  const enqueue = (i: number, j: number): void => {
    const key = i * width + j;
    if (!visited.has(key)) {
      visited.add(key);
      queue.push({ i, j });
    }
  };

  while (head < queue.length) {
    const { i, j } = queue[head++]!;
    if (i === lenA && j === lenB) {
      return true;
    }

    const segA = i < lenA ? a[i] : undefined;
    const segB = j < lenB ? b[j] : undefined;

    if (segA === "**") {
      enqueue(i + 1, j);
    }
    if (segB === "**") {
      enqueue(i, j + 1);
    }

    if (segA === undefined || segB === undefined) {
      continue;
    }

    if (segA === "**" && segB === "**") {
      // Both consume any segment; the epsilon transitions above cover progress.
      continue;
    } else if (segA === "**") {
      // '**' matches any arbitrary segment that segB can produce.
      enqueue(i, j + 1);
    } else if (segB === "**") {
      enqueue(i + 1, j);
    } else if (segmentsPotentiallyOverlap(segA, segB)) {
      enqueue(i + 1, j + 1);
    }
  }

  return false;
}

function segmentMatchesPattern(patternSegment: string, pathSegment: string): boolean {
  const patternChars = Array.from(patternSegment);
  const pathChars = Array.from(pathSegment);
  const memo = new Map<string, boolean>();

  const dp = (i: number, j: number): boolean => {
    const key = `${i},${j}`;
    const cached = memo.get(key);
    if (cached !== undefined) {
      return cached;
    }

    let result: boolean;
    if (i === patternChars.length && j === pathChars.length) {
      result = true;
    } else if (i === patternChars.length) {
      result = false;
    } else if (patternChars[i] === "*") {
      // '*' matches zero characters or consumes one literal path character.
      result = dp(i + 1, j) || (j < pathChars.length && dp(i, j + 1));
    } else if (j === pathChars.length) {
      result = false;
    } else if (patternChars[i] === "?" || patternChars[i] === pathChars[j]) {
      result = dp(i + 1, j + 1);
    } else {
      result = false;
    }

    memo.set(key, result);
    return result;
  };

  return dp(0, 0);
}

export function globMatchesPath(pattern: string, filePath: string): boolean {
  const patternSegments = normalizeSegments(pattern);
  const pathSegments = normalizeSegments(filePath);

  if (patternSegments.length === 0 || pathSegments.length === 0) {
    return false;
  }

  const memo = new Map<string, boolean>();

  const match = (i: number, j: number): boolean => {
    const key = `${i},${j}`;
    const cached = memo.get(key);
    if (cached !== undefined) {
      return cached;
    }

    let result: boolean;
    if (i === patternSegments.length && j === pathSegments.length) {
      result = true;
    } else if (i === patternSegments.length) {
      result = false;
    } else if (patternSegments[i] === "**") {
      // '**' matches zero or more path segments.
      result = match(i + 1, j) || (j < pathSegments.length && match(i, j + 1));
    } else if (j === pathSegments.length) {
      result = false;
    } else {
      result =
        segmentMatchesPattern(patternSegments[i]!, pathSegments[j]!) && match(i + 1, j + 1);
    }

    memo.set(key, result);
    return result;
  };

  return match(0, 0);
}
