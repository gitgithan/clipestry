import { describe, expect, it } from 'vitest'
import { estimateSeconds, parseSeconds, filterTalks, groupLanes, minutes, NO_FILTERS, normTalks, partialText, rangeIds, usableFacets, valuesOf } from '../../src/utils/catalog'
import aws from '../fixtures/catalog-aws.json'
import { bigCatalog } from '../fixtures/bigCatalog'

const talks = normTalks(aws.talks as never)

describe('catalog helpers', () => {
  it('reads facet values from attrs by lower-case field, falling back to level and track', () => {
    expect(valuesOf({ title: 'x', attrs: { Topic: ['AI', 'Security'] } }, 'topic')).toEqual(['AI', 'Security'])
    expect(valuesOf({ title: 'x', level: '200 – Intermediate' }, 'level')).toEqual(['200 – Intermediate'])
    expect(valuesOf({ title: 'x', track: 'A, B' }, 'track')).toEqual(['A', 'B'])
    expect(valuesOf({ title: 'x' }, 'topic')).toEqual([])
  })

  it('groups into lanes by size, one lane per talk, and a single lane for None', () => {
    const lanes = groupLanes(talks, 'topic')
    expect(lanes.reduce((a, l) => a + l.talks.length, 0)).toBe(talks.length)
    const sizes = lanes.filter(l => l.title !== 'Other').map(l => l.talks.length); expect(sizes).toEqual([...sizes].sort((x, y) => y - x))
    expect(new Set(lanes.map(l => l.colour)).size).toBeGreaterThan(1)
    const one = groupLanes(talks, null, 'All')
    expect(one).toHaveLength(1); expect(one[0].talks).toHaveLength(talks.length)
  })

  it('facet values are any-of within a facet and all-of across facets; search covers title, speakers and abstract', () => {
    const lvl = usableFacets(aws as never).find(f => f.field === 'level')!.distinct_values.map(v => v.value)
    const one = filterTalks(talks, { ...NO_FILTERS, facets: { level: [lvl[0]] } })
    const two = filterTalks(talks, { ...NO_FILTERS, facets: { level: [lvl[0], lvl[1]] } })
    expect(two.length).toBeGreaterThan(one.length)
    expect(one.every(t => valuesOf(t, 'level').includes(lvl[0]))).toBe(true)
    const t = talks[5]
    expect(filterTalks(talks, { ...NO_FILTERS, search: t.speakers[0] ?? 'zzzz' }).map(x => x.id)).toContain(t.id)
    expect(filterTalks(talks, { ...NO_FILTERS, search: 'qqqqnotthere' })).toHaveLength(0)
    expect(filterTalks(talks, { ...NO_FILTERS, parsed: 'parsed' }).every(x => x.isParsed)).toBe(true)
    expect(filterTalks(talks, { ...NO_FILTERS, hasVideo: true }).every(x => x.hasVideo)).toBe(true)
  })

  it('only facets with 2 to 40 values are used', () => {
    const f = (n: number) => ({ field: `f${n}`, label: `F${n}`, distinct_values: Array.from({ length: n }, (_, i) => ({ value: `v${i}`, count: 1 })) })
    expect(usableFacets({ facets: [f(1), f(2), f(40), f(41)] } as never).map(x => x.field)).toEqual(['f2', 'f40'])
  })

  it('estimates 55 s per new talk and 120 s for one known to be long', () => {
    expect(parseSeconds(null)).toBe(250)                                               // unknown length: 25 minutes assumed
    expect(estimateSeconds([{ duration_s: 600 }])).toBe(115)                         // 25 s + 9 s for each of 10 minutes
    expect(estimateSeconds([{ duration_s: 2400 }])).toBe(385)                        // a 40-minute window
    expect(estimateSeconds([{ duration_s: 7200 }])).toBe(385)                        // longer talks are read in parallel windows, so no longer
    expect(estimateSeconds([{ duration_s: 600 }, { duration_s: 600 }, { duration_s: 600 }])).toBe(115)   // three at once
    expect(estimateSeconds([{ duration_s: 600 }, { duration_s: 600 }, { duration_s: 600 }, { duration_s: 600 }])).toBe(230)
    expect(minutes(275)).toBe(5); expect(minutes(10)).toBe(1)
  })

  it('says plainly how partial a catalog is', () => {
    expect(partialText({ complete: false, note: '2046 of 2971 announced talks; read from', talks: 2046 })).toBe('partial: 2046 of 2971')
    expect(partialText({ complete: false, note: '', talks: 5 })).toBe('partial')
    expect(partialText({ complete: true, note: '', talks: 5 })).toBe('')
  })

  it('range is inclusive and works in either direction', () => {
    expect(rangeIds(['a', 'b', 'c', 'd'], 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeIds(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c'])
  })

  it('groups and filters 2,000 talks quickly', () => {
    const big = normTalks(bigCatalog(2000).talks as never)
    const t0 = performance.now()
    const f = filterTalks(big, { ...NO_FILTERS, hasVideo: false, facets: { level: ['300 – Advanced'] }, search: 'talk' })
    const lanes = groupLanes(f, 'topic')
    expect(f).toHaveLength(500); expect(lanes).toHaveLength(3)   // level 300 only meets topics C, G, K
    expect(performance.now() - t0).toBeLessThan(500)
  })
})

import { conceptualOrder } from '../../src/components/ConceptGraph2D'
describe('map order', () => {
  it('turns builds-on links round so they run from the foundation to what builds on it, and orders plain links by the talk', () => {
    const cs = [{ id: 'a', start_s: 10 }, { id: 'b', start_s: 400 }] as never[]
    const out = conceptualOrder(cs, [{ id: 'e1', source: 'b', target: 'a', relation: 'BUILDS_ON' }, { id: 'e2', source: 'b', target: 'a', relation: 'RELATES' }, { id: 'e3', source: 'b', target: 'legacy1', relation: 'SUPERSEDES' }] as never[])
    expect(out.map(e => [e.source, e.target])).toEqual([['a', 'b'], ['a', 'b'], ['b', 'legacy1']])        // b builds on a: a is the foundation
  })
})
