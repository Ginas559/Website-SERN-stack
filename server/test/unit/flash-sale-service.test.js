const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const flashSaleService = require("../../src/services/flashSaleService");
const flashSaleModel = require("../../src/models/flashSaleModel");
const bookModel = require("../../src/models/bookModel");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: flashSaleService", () => {
    it("TC-UNIT-FS-01: chặn tên không hợp lệ, mức giảm ngoài 1..100 và danh sách sách rỗng/trùng", async () => {
        const basePayload = {
            name: "Flash Sale 12.12",
            discountPercent: 30,
            startsAt: "2026-12-15T10:00:00.000Z",
            endsAt: "2026-12-15T12:00:00.000Z",
            bookIds: [1, 2],
        };

        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, name: "   " }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, name: "A".repeat(121) }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, discountPercent: 0 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, discountPercent: 101 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, discountPercent: 12.5 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, bookIds: [] }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, bookIds: [1, 1] }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => flashSaleService.create({ ...basePayload, bookIds: [-5] }),
            (err) => err.statusCode === 400
        );
    });

    it("TC-UNIT-FS-02: chặn khung thời gian không hợp lệ (endsAt <= startsAt hoặc ngày sai)", async () => {
        await assert.rejects(
            () => flashSaleService.create({
                name: "Sale khung giờ lỗi",
                discountPercent: 20,
                startsAt: "2026-12-15T12:00:00.000Z",
                endsAt: "2026-12-15T12:00:00.000Z",
                bookIds: [1],
            }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () => flashSaleService.create({
                name: "Sale ngày không hợp lệ",
                discountPercent: 20,
                startsAt: "invalid-date",
                endsAt: "2026-12-15T14:00:00.000Z",
                bookIds: [1],
            }),
            (err) => err.statusCode === 400
        );
    });

    it("TC-UNIT-FS-03: chặn sách không tồn tại/đã xóa mềm và tạo thành công khi hợp lệ", async () => {
        stubs.stub(bookModel, "findById", async (id) => {
            if (id === 1) return { id: 1, title: "Clean Code", isDelete: 0 };
            if (id === 2) return { id: 2, title: "Ngừng bán", isDelete: 1 };
            return null;
        });

        await assert.rejects(
            () => flashSaleService.create({
                name: "Sale sách ngừng bán",
                discountPercent: 25,
                startsAt: "2026-12-15T10:00:00.000Z",
                endsAt: "2026-12-15T12:00:00.000Z",
                bookIds: [1, 2],
            }),
            (err) => err.statusCode === 400
        );

        let captured = null;
        stubs.stub(flashSaleModel, "create", async (payload) => {
            captured = payload;
            return { id: 99, ...payload };
        });

        const created = await flashSaleService.create({
            name: "  Flash Sale Hợp Lệ  ",
            discountPercent: 40,
            startsAt: "2026-12-15T10:00:00.000Z",
            endsAt: "2026-12-15T12:00:00.000Z",
            bookIds: [1],
        });

        assert.equal(created.id, 99);
        assert.equal(captured.name, "Flash Sale Hợp Lệ");
        assert.equal(captured.discountPercent, 40);
        assert.deepEqual(captured.bookIds, [1]);
        assert.ok(captured.startsAt instanceof Date);
        assert.ok(captured.endsAt instanceof Date);
    });

    it("TC-UNIT-FS-04: list và changeStatus kiểm tra ID (400), không tìm thấy (404) và cập nhật thành công", async () => {
        stubs.stub(flashSaleModel, "findAll", async () => [{ id: 1, name: "Sale A" }]);
        const rows = await flashSaleService.list();
        assert.equal(rows.length, 1);

        await assert.rejects(
            () => flashSaleService.changeStatus(0, true),
            (err) => err.statusCode === 400
        );

        stubs.stub(flashSaleModel, "changeStatus", async (id, isDeleted) => {
            if (id === 404) return null;
            return { id, isDeleted };
        });

        await assert.rejects(
            () => flashSaleService.changeStatus(404, true),
            (err) => err.statusCode === 404
        );

        const updated = await flashSaleService.changeStatus(10, true);
        assert.deepEqual(updated, { id: 10, isDeleted: true });
    });
});
