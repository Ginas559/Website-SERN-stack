export function mergeReadReceipt(receipts, conversationId, readerId, lastReadAt) {
  if (conversationId == null || readerId == null || typeof lastReadAt !== 'string' || !lastReadAt) {
    return receipts
  }

  const incomingTime = Date.parse(lastReadAt)
  if (!Number.isFinite(incomingTime)) return receipts

  const conversationKey = String(conversationId)
  const readerKey = String(readerId)
  const currentTime = Date.parse(receipts[conversationKey]?.[readerKey])
  if (Number.isFinite(currentTime) && currentTime >= incomingTime) return receipts

  return {
    ...receipts,
    [conversationKey]: {
      ...receipts[conversationKey],
      [readerKey]: new Date(incomingTime).toISOString(),
    },
  }
}
