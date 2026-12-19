export const COMMUNITY_TOPIC_OPTIONS = [
  { code: 'BOOK_REVIEW', label: 'Review sách' },
  { code: 'BOOK_RECOMMENDATION', label: 'Gợi ý sách nên đọc' },
  { code: 'FAVORITE_QUOTE', label: 'Trích dẫn yêu thích' },
  { code: 'READING_CORNER', label: 'Góc đọc sách' },
  { code: 'QA', label: 'Hỏi đáp' },
  { code: 'GENERAL', label: 'Chung' },
]

const TOPIC_LABELS = Object.fromEntries(COMMUNITY_TOPIC_OPTIONS.map((topic) => [topic.code, topic.label]))

export function topicLabel(code) {
  return TOPIC_LABELS[code] || code
}
