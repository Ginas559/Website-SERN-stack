const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const paymentService = require("../../src/services/paymentService");
const orderModel = require("../../src/models/orderModel");
const orderService = require("../../src/services/orderService");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

describe("Unit: paymentService (VNPAY)", () => {
    it("TC-UNIT-PAY-01: sortObject & buildSignData sap xep key va encode dung chuan", () => {
        const sorted = paymentService.sortObject({ b: "hello world", a: 100, c: "" });
        assert.deepEqual(Object.keys(sorted), ["a", "b"]);
        assert.equal(paymentService.buildSignData(sorted), "a=100&b=hello+world");
    });

    it("TC-UNIT-PAY-02: getVnpayResponseText tra ve thong diep dung va fallback", () => {
        assert.equal(paymentService.getVnpayResponseText("00"), "Giao dịch thành công.");
        assert.equal(paymentService.getVnpayResponseText("24"), "Giao dịch không thành công do khách hàng hủy giao dịch.");
        assert.equal(paymentService.getVnpayResponseText("UNKNOWN"), "Giao dịch thanh toán không thành công.");
    });

    it("TC-UNIT-PAY-03: generatePaymentUrl tao URL hop le va verifyPaymentSignature xac thuc dung", () => {
        const url = paymentService.generatePaymentUrl({ id: "ORD-100", total: 150000 }, { ipAddr: "127.0.0.1, 10.0.0.1" });
        const parsed = new URL(url);
        const queryObj = Object.fromEntries(parsed.searchParams.entries());

        assert.equal(queryObj.vnp_TxnRef, "ORD-100");
        assert.equal(queryObj.vnp_Amount, "15000000");
        assert.equal(queryObj.vnp_IpAddr, "127.0.0.1");
        assert.equal(paymentService.verifyPaymentSignature(queryObj), true);

        const tampered = { ...queryObj, vnp_Amount: "100" };
        assert.equal(paymentService.verifyPaymentSignature(tampered), false);
    });

    it("TC-UNIT-PAY-03A: chi cho phep URL callback VNPAY da cau hinh", () => {
        const config = require("../../src/config/config");
        const order = { id: "ORD-RETURN-URL", total: 100000 };
        const configuredUrl = new URL(config.vnpay.returnUrl);
        const otherOrigin = new URL(configuredUrl);
        otherOrigin.hostname = "untrusted-callback.invalid";

        const paymentUrl = paymentService.generatePaymentUrl(order, {
            returnUrl: config.vnpay.returnUrl
        });
        assert.equal(new URL(paymentUrl).searchParams.get("vnp_ReturnUrl"), config.vnpay.returnUrl);

        assert.throws(
            () => paymentService.generatePaymentUrl(order, { returnUrl: otherOrigin.toString() }),
            /Chỉ được sử dụng URL phản hồi VNPAY đã cấu hình/
        );
        assert.throws(
            () => paymentService.generatePaymentUrl(order, {
                returnUrl: new URL("/untrusted-path", configuredUrl).toString()
            }),
            /Chỉ được sử dụng URL phản hồi VNPAY đã cấu hình/
        );
    });

    it("TC-UNIT-PAY-04: createPaymentUrlForOrder chan don da thanh toan, da huy hoac khong co quyen", async () => {
        stubs.stub(orderModel, "findById", async (id) => {
            if (id === "missing") return null;
            if (id === "other-user") return { id, user_id: "u2", status: 0, total: 100000, payment_method: "VNPAY" };
            if (id === "paid") return { id, user_id: "u1", status: 1, total: 100000, payment_method: "VNPAY" };
            if (id === "cancelled") return { id, user_id: "u1", status: 4, total: 100000, payment_method: "VNPAY" };
            if (id === "cod") return { id, user_id: "u1", status: 0, total: 100000, payment_method: "COD" };
            return { id, user_id: "u1", status: 0, total: 100000, payment_method: "VNPAY" };
        });
        stubs.stub(orderModel, "updatePaymentUrl", async () => true);

        await assert.rejects(() => paymentService.createPaymentUrlForOrder("", "u1"), /Mã đơn hàng không hợp lệ/);
        await assert.rejects(() => paymentService.createPaymentUrlForOrder("missing", "u1"), /Không tìm thấy đơn hàng/);
        await assert.rejects(() => paymentService.createPaymentUrlForOrder("other-user", "u1"), /không có quyền/);
        await assert.rejects(() => paymentService.createPaymentUrlForOrder("paid", "u1"), /đã được xác nhận/);
        await assert.rejects(() => paymentService.createPaymentUrlForOrder("cancelled", "u1"), /đã bị hủy/);
        await assert.rejects(() => paymentService.createPaymentUrlForOrder("cod", "u1"), /Chỉ đơn hàng sử dụng VNPAY/);

        const res = await paymentService.createPaymentUrlForOrder("ok", "u1");
        assert.equal(res.orderId, "ok");
        assert.match(res.paymentUrl, /^https:\/\/sandbox\.vnpayment\.vn/);
    });

    it("TC-UNIT-PAY-05: processPaymentReturn xu ly thanh cong va that bai dung chuan", async () => {
        const url = paymentService.generatePaymentUrl({ id: "ORD-200", total: 200000 });
        const params = Object.fromEntries(new URL(url).searchParams.entries());
        delete params.vnp_SecureHash;
        params.vnp_ResponseCode = "00";
        params.vnp_TransactionStatus = "00";
        params.vnp_TransactionNo = "123456";

        const sorted = paymentService.sortObject(params);
        const signData = paymentService.buildSignData(sorted);
        const crypto = require("crypto");
        params.vnp_SecureHash = crypto.createHmac("sha512", process.env.VNP_HASH_SECRET).update(Buffer.from(signData, "utf-8")).digest("hex");

        stubs.stub(orderModel, "findById", async () => ({ id: "ORD-200", total: 200000, status: 0, payment_method: "VNPAY" }));
        stubs.stub(orderModel, "updatePaymentSuccess", async (id) => ({ id, status: 1 }));
        stubs.stub(orderService, "dispatchGhnForPaidOrder", async () => ({ id: "ORD-200", status: 1 }));

        const successResult = await paymentService.processPaymentReturn(params);
        assert.equal(successResult.isSuccess, true);
        assert.equal(successResult.order.status, 1);

        await assert.rejects(
            () => paymentService.processPaymentReturn({ ...params, vnp_Amount: "100" }),
            /Chữ ký giao dịch VNPAY không hợp lệ/
        );
    });

    it("TC-UNIT-PAY-06: processPaymentIPN tra ve ma RspCode dung cho checksum sai, don da xac nhan va thanh cong", async () => {
        const badChecksum = await paymentService.processPaymentIPN({ vnp_SecureHash: "invalid" });
        assert.deepEqual(badChecksum, { RspCode: "97", Message: "Invalid Checksum" });

        const url = paymentService.generatePaymentUrl({ id: "ORD-300", total: 50000 });
        const params = Object.fromEntries(new URL(url).searchParams.entries());
        delete params.vnp_SecureHash;
        params.vnp_ResponseCode = "00";
        params.vnp_TransactionStatus = "00";
        const sorted = paymentService.sortObject(params);
        const crypto = require("crypto");
        params.vnp_SecureHash = crypto.createHmac("sha512", process.env.VNP_HASH_SECRET).update(Buffer.from(paymentService.buildSignData(sorted), "utf-8")).digest("hex");

        stubs.stub(orderModel, "findById", async () => ({ id: "ORD-300", total: 50000, status: 1, payment_method: "VNPAY" }));
        const alreadyPaid = await paymentService.processPaymentIPN(params);
        assert.deepEqual(alreadyPaid, { RspCode: "02", Message: "Order already confirmed" });
    });
});
