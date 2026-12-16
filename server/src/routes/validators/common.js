const { body, query } = require("express-validator");

const PAGE_MESSAGE = "Trang phải là số nguyên lớn hơn 0.";
const LIMIT_MESSAGE = "Số lượng mỗi trang phải từ 1 đến 100.";
const SEARCH_MESSAGE = "Từ khóa tìm kiếm phải là chuỗi.";
const IS_DELETE_MESSAGE = "Cờ trạng thái xóa phải là 0 hoặc 1.";

function optionalBody(field, optional) {
    return optional ? body(field).optional() : body(field);
}

function pageQuery({ max } = {}) {
    return query("page")
        .optional()
        .isInt(max === undefined ? { min: 1 } : { min: 1, max })
        .withMessage(PAGE_MESSAGE)
        .bail()
        .toInt();
}

function limitQuery({ max = 100, message = LIMIT_MESSAGE } = {}) {
    return query("limit")
        .optional()
        .isInt({ min: 1, max })
        .withMessage(message)
        .bail()
        .toInt();
}

function searchQuery() {
    return query("search")
        .optional()
        .isString()
        .withMessage(SEARCH_MESSAGE)
        .bail()
        .trim();
}

function isDeleteQuery() {
    return query("isDelete")
        .optional()
        .isIn(["0", "1", 0, 1])
        .withMessage(IS_DELETE_MESSAGE)
        .bail()
        .toInt();
}

module.exports = {
    PAGE_MESSAGE,
    LIMIT_MESSAGE,
    SEARCH_MESSAGE,
    IS_DELETE_MESSAGE,
    optionalBody,
    pageQuery,
    limitQuery,
    searchQuery,
    isDeleteQuery
};
