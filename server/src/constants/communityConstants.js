const COMMUNITY_TOPICS = Object.freeze({
    BOOK_REVIEW: Object.freeze({ code: "BOOK_REVIEW", label: "Review sách" }),
    BOOK_RECOMMENDATION: Object.freeze({ code: "BOOK_RECOMMENDATION", label: "Gợi ý sách nên đọc" }),
    FAVORITE_QUOTE: Object.freeze({ code: "FAVORITE_QUOTE", label: "Trích dẫn yêu thích" }),
    READING_CORNER: Object.freeze({ code: "READING_CORNER", label: "Góc đọc sách" }),
    QA: Object.freeze({ code: "QA", label: "Hỏi đáp" }),
    GENERAL: Object.freeze({ code: "GENERAL", label: "Chung" })
});

const COMMUNITY_TOPIC_CODES = Object.freeze(Object.keys(COMMUNITY_TOPICS));

const MAX_POST_CONTENT_LENGTH = 3000;
const MAX_COMMENT_CONTENT_LENGTH = 1000;

const COMMUNITY_IMAGE_FOLDER = "website/community";

module.exports = {
    COMMUNITY_TOPICS,
    COMMUNITY_TOPIC_CODES,
    MAX_POST_CONTENT_LENGTH,
    MAX_COMMENT_CONTENT_LENGTH,
    COMMUNITY_IMAGE_FOLDER
};
