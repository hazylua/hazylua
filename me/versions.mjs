const apiHeaders = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};

async function read(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function released({ release, tag }) {
  const releases = await (await read(`https://api.github.com/repos/hazylua/${release}/releases?per_page=30`, apiHeaders)).json();
  const newest = releases.find((one) => !one.draft && !one.prerelease && one.tag_name.startsWith(tag));
  if (!newest) throw new Error(`${release}: no release tagged ${tag}…`);
  return newest.tag_name.slice(tag.length);
}

const inFile = async ({ file }) => (await (await read(`https://raw.githubusercontent.com/hazylua/${file}`)).text()).trim();

export async function readFact(value, selfVersion) {
  if (typeof value === "string") return value;
  if (value.self) return selfVersion;
  try {
    return await (value.release ? released(value) : inFile(value));
  } catch (error) {
    console.warn(`left out of its card: ${error.message}`);
    return undefined;
  }
}
