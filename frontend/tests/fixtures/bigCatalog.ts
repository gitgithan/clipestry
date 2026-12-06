// A synthetic conference with many talks, for the "2,000 talks stay fast" tests. Shape of GET /api/catalog/{id}.
export function bigCatalog(n = 2000) {
  const topics = Array.from({ length: 12 }, (_, i) => `Topic ${String.fromCharCode(65 + i)}`)
  const levels = ['100 – Foundational', '200 – Intermediate', '300 – Advanced', '400 – Expert']
  const talks = Array.from({ length: n }, (_, i) => ({
    id: `big-${i}`, title: `Talk number ${i} about ${topics[i % 12].toLowerCase()}`, track: topics[i % 12], level: levels[i % 4],
    speakers: [`Speaker ${i % 97}`], abstract: `Abstract of talk ${i}. `.repeat(8), url: null,
    video_id: i % 10 < 7 ? `BIG${String(i).padStart(8, '0')}` : null, provenance: 'catalog', parsed: i % 50 === 0,
    attrs: { Topic: [topics[i % 12]], Level: [levels[i % 4]] },
  }))
  const count = (f: (i: number) => string, vals: string[]) => vals.map(v => ({ value: v, count: talks.filter((_, i) => f(i) === v).length }))
  return {
    id: 'big', name: `Big conference ${n}`, organizer: 'Test', year: 2026, complete: true, note: '', lane_field: 'topic',
    facets: [
      { field: 'topic', label: 'Topic', coverage: 1, distinct_values: count(i => topics[i % 12], topics) },
      { field: 'level', label: 'Level', coverage: 1, distinct_values: count(i => levels[i % 4], levels) },
    ],
    talks,
  }
}
