/* The source keeps quests that were removed from the game. They are dropped here,
   once, before anything else reads the data. */
type Raw = any

/** Tasks and items as if the retired quests had never existed. */
export function withoutRetired(tasks: Raw, items: Raw, ids: string[]): { tasks: Raw; items: Raw } {
  const retired = new Set(ids)
  const kept = Object.values<Raw>(tasks.tasks).filter((t) => !retired.has(t.id)).map((t) => ({
    ...t,
    taskRequirements: t.taskRequirements.filter((r: Raw) => !retired.has(r.task)),
    failConditions: t.failConditions.filter((f: Raw) => f.type !== 'taskStatus' || !retired.has(f.task)),
  }))

  /* A trader offer may still name a retired quest as its unlock. The quests now
     giving it are known by their rewards: one offer for each, any of them will do. */
  const relink = (item: Raw) => ({
    ...item,
    buyFromTrader: item.buyFromTrader.flatMap((offer: Raw) => (retired.has(offer.taskUnlock)
      ? kept
        .filter((t) => t.finishRewards.offerUnlock.some((o: Raw) => o.item === item.id && o.trader === offer.trader))
        .map((t) => ({ ...offer, taskUnlock: t.id }))
      : [offer])),
  })
  return {
    tasks: { ...tasks, tasks: Object.fromEntries(kept.map((t) => [t.id, t])) },
    items: {
      ...items,
      items: Object.fromEntries(Object.entries<Raw>(items.items).map(([id, item]) =>
        [id, item.buyFromTrader?.some((o: Raw) => retired.has(o.taskUnlock)) ? relink(item) : item])),
    },
  }
}
