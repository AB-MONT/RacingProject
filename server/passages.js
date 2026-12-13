// Fetches a race passage from the first available quote API, trying a backup on failure.
async function fetchRacePassage() {
  const sources = [
    {
      name: "ZenQuotes",
      url: "https://zenquotes.io/api/random",
      getPassage: (data) => data[0]?.q,
    },
    {
      name: "DummyJSON",
      url: "https://dummyjson.com/quotes/random",
      getPassage: (data) => data.quote,
    },
  ];
  const failures = [];

  for (const source of sources) {
    try {
      const response = await fetch(source.url, {
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const passage = source.getPassage(data)?.trim();
      if (!passage) {
        throw new Error("Empty quote received");
      }

      return passage;
    } catch (error) {
      console.warn(`Failed to fetch quote from ${source.name}:`, error);
      failures.push(`${source.name}: ${error.message}`);
    }
  }

  throw new Error(`All quote APIs failed: ${failures.join("; ")}`);
}

module.exports = { fetchRacePassage };
