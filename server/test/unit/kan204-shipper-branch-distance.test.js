const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const orderAssignmentService = require("../../src/services/orderAssignmentService");
const orderAssignmentModel = require("../../src/models/orderAssignmentModel");
const shippingDistanceService = require("../../src/services/shippingDistanceService");
const shippingDistanceModel = require("../../src/models/shippingDistanceModel");
const ghnService = require("../../src/services/ghnService");
const storePolicyService = require("../../src/services/storePolicyService");
const branchModel = require("../../src/models/branchModel");

const stubs = createStubManager();
const originalFetch = global.fetch;

const SHIPPER_ID = "2fdb7171-1b32-4b1c-9459-ecbe470d2e03";
const CU_CHI_POINT = { lat: 11.0067, lng: 106.4932 };
const DISTANCE = { address: "1 Le Loi Quan 1", normalized: "1 le loi quan 1" };

function legacyKey(prefix = "") {
    const originAddress = "huyen cu chi tp ho chi minh viet nam";
    const destinationAddress = "phuong ben nghe quan 1 tp ho chi minh viet nam";
    return crypto.createHash("sha256").update(`v2-administrative|${prefix}origin:${originAddress}|destination:${destinationAddress}`).digest("hex");
}

// Nominatim/OSRM stub: Q1 destination geocode, origin branch geocode, OSRM theo origin dau tien
function stubGeoFetch(calls) {
    global.fetch = async (url) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("nominatim")) {
            const q = decodeURIComponent(target.match(/q=([^&]*)/)[1]).toLowerCase();
            if (q.includes("cu chi") || q.includes("củ chi")) {
                return { ok: true, json: async () => [{
                    lat: String(CU_CHI_POINT.lat),
                    lon: String(CU_CHI_POINT.lng),
                    display_name: "Huyện Củ Chi, TP. Hồ Chí Minh, Việt Nam",
                    address: { county: "Huyện Củ Chi", city: "TP. Hồ Chí Minh", country: "Việt Nam" }
                }] };
            }
            if (q.includes("quan 1") || q.includes("quận 1")) {
                return { ok: true, json: async () => [{
                    lat: "10.7769",
                    lon: "106.7009",
                    display_name: "Quận 1, TP. Hồ Chí Minh, Việt Nam",
                    address: { suburb: "Phường Bến Nghé", city_district: "Quận 1", city: "TP. Hồ Chí Minh", country: "Việt Nam" }
                }] };
            }
            return { ok: true, json: async () => [] };
        }
        if (target.includes("router.project-osrm.org")) {
            const startsFromBranch = target.includes(`${CU_CHI_POINT.lng},${CU_CHI_POINT.lat}`);
            const meters = startsFromBranch ? 35000 : 12000;
            return { ok: true, json: async () => ({ routes: [{ distance: meters, duration: 900 }] }) };
        }
        throw new Error(`Unexpected outbound request: ${target}`);
    };
}

afterEach(() => {
    stubs.restoreAll();
    global.fetch = originalFetch;
});

describe("KAN-204: shipper assignments tra ve chi nh truc thuoc", () => {
    it("TC-KAN204-01: du branch {id, code, name, address, phone} ca khi assignments rong", async () => {
        stubs.stub(orderAssignmentModel, "findUserForAssignment", async () => ({
            id: SHIPPER_ID, role: "Shipper", branch_id: 9, isDelete: 0, isVerified: 1
        }));
        stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({
            id: 9, code: "CN09", name: "Chi nhánh 9", address: "9 Nguyễn Huệ", phone: "0900000009",
            isDelete: 0, is_active: 1
        }));
        stubs.stub(orderAssignmentModel, "findForShipper", async () => ({
            assignments: [], total: 0, page: 1, limit: 20, totalPages: 1
        }));

        const result = await orderAssignmentService.getAssignmentsForShipper({ shipperId: SHIPPER_ID });
        assert.deepEqual(result.branch, { id: 9, code: "CN09", name: "Chi nhánh 9", address: "9 Nguyễn Huệ", phone: "0900000009", lat: null, lng: null });
        assert.deepEqual(result.assignments, []);
        assert.equal(result.total, 0);
    });

    it("TC-KAN204-02: branch payload day du khi co don va giu nguyen cac truong cu", async () => {
        stubs.stub(orderAssignmentModel, "findUserForAssignment", async () => ({
            id: SHIPPER_ID, role: "Shipper", branch_id: 9, isDelete: 0, isVerified: 1
        }));
        stubs.stub(orderAssignmentModel, "findBranchForUpdate", async () => ({
            id: 9, code: "CN09", name: "Chi nhánh 9", address: "9 Nguyễn Huệ", phone: null, isDelete: 0, is_active: 1
        }));
        stubs.stub(orderAssignmentModel, "findForShipper", async () => ({
            assignments: [{
                id: "assignment-1", order_id: "order-1", shipper_id: SHIPPER_ID, assigned_by: "admin-1",
                status: "ASSIGNED", isActive: true, orderStatus: 1, total: 45000, total_quantity: 1,
                payment_method: "COD", orderBranchId: 9, branchCode: "CN09", branchName: "Chi nhánh 9",
                branchAddress: "9 Nguyễn Huệ", branchPhone: null,
                ghn_info: JSON.stringify({ receiverName: "Người nhận", address: "Địa chỉ giao" })
            }],
            total: 1, page: 1, limit: 20, totalPages: 1
        }));

        const result = await orderAssignmentService.getAssignmentsForShipper({ shipperId: SHIPPER_ID });
        assert.equal(result.branch.phone, null);
        assert.equal(result.assignments[0].order.branchName, "Chi nhánh 9");
        assert.equal(result.assignments[0].order.shippingInfo.address, "Địa chỉ giao");
    });
});

describe("KAN-204: khoang cach noi thanh xuat phat tu dung chi nhanh", () => {
    it("TC-KAN204-ADMIN-01: chi gui phuong quan tinh va Viet Nam len Nominatim", () => {
        const query = shippingDistanceService.buildAdministrativeGeocodingQuery({
            wardName: "Phường Linh Trung",
            districtName: "Quận Thủ Đức",
            provinceName: "TP. Hồ Chí Minh"
        });
        assert.equal(query, "Phường Linh Trung, Quận Thủ Đức, TP. Hồ Chí Minh, Việt Nam");
        assert.equal(query.includes("223A"), false);
        assert.equal(query.includes("Hoàng Diệu 2"), false);
    });

    it("TC-KAN204-ADMIN-NORM: normalize phuong va khong dau", () => {
        assert.equal(shippingDistanceService.normalizeAdministrativeName("Phường Linh Xuân"), "linh xuan");
        assert.equal(shippingDistanceService.normalizeAdministrativeName("Quận Thủ Đức"), "thu duc");
        assert.equal(shippingDistanceService.normalizeAdministrativeName("TP. Hồ Chí Minh"), "ho chi minh");
    });

    it("TC-KAN204-ADMIN-LINH-XUAN: origin chap nhan ward du khi district khong co trong result", () => {
        const validation = shippingDistanceService.validateAdministrativeResult({
            lat: "10.8601617",
            lon: "106.7602565",
            address: {
                suburb: "Phường Linh Xuân",
                city: "Thành phố Hồ Chí Minh",
                country: "Việt Nam"
            }
        }, {
            wardName: "Phường Linh Xuân",
            districtName: "Thành Phố Thủ Đức",
            provinceName: "TP. Hồ Chí Minh"
        }, "origin");
        assert.equal(validation.wardMatched, true);
        assert.equal(validation.provinceMatched, true);
        assert.equal(validation.accepted, true);
        assert.equal(validation.reason, null);
    });

    it("TC-KAN204-ADMIN-LINH-XUAN-DEST: destination chap nhan ward du khi district khong co trong result", () => {
        const validation = shippingDistanceService.validateAdministrativeResult({
            lat: "10.8544130",
            lon: "106.7546693",
            address: {
                suburb: "Phường Linh Xuân",
                city: "Thành phố Hồ Chí Minh",
                country: "Việt Nam"
            }
        }, {
            wardName: "Phường Linh Xuân",
            districtName: "Thành Phố Thủ Đức",
            provinceName: "TP. Hồ Chí Minh"
        }, "destination");
        assert.equal(validation.wardMatched, true);
        assert.equal(validation.provinceMatched, true);
        assert.equal(validation.districtMatched, false);
        assert.equal(validation.accepted, true);
        assert.equal(validation.reason, null);
    });

    it("TC-KAN204-ADMIN-PHUONG10: tu choi Binh Phu va phuong chi khop province", () => {
        const validation = shippingDistanceService.validateAdministrativeResult({
            address: {
                suburb: "Phường Bình Phú",
                city: "Thành phố Hồ Chí Minh",
                country: "Việt Nam"
            }
        }, {
            wardName: "Phường 10",
            districtName: "Quận 6",
            provinceName: "TP. Hồ Chí Minh"
        }, "destination");
        assert.equal(validation.wardMatched, false);
        assert.equal(validation.provinceMatched, true);
        assert.equal(validation.districtMatched, false);
        assert.equal(validation.accepted, false);
    });

    it("TC-KAN204-ADMIN-WARD: tu choi ket qua chi khop province", () => {
        const validation = shippingDistanceService.validateAdministrativeResult({
            address: {
                suburb: "Phường khác",
                city: "Thành phố Hồ Chí Minh",
                city_district: "Quận 6",
                country: "Việt Nam"
            }
        }, {
            wardName: "Phường 10",
            districtName: "Quận 6",
            provinceName: "TP. Hồ Chí Minh"
        }, "destination");
        assert.equal(validation.wardMatched, false);
        assert.equal(validation.provinceMatched, true);
        assert.equal(validation.accepted, false);
    });

    it("TC-KAN204-ADMIN-NO-RESULT: khong geocode thi khong goi OSRM", async () => {
        stubs.stub(shippingDistanceModel, "findByAddressKey", async () => null);
        let osrmCalls = 0;
        global.fetch = async (url) => {
            if (String(url).includes("router.project-osrm.org")) osrmCalls += 1;
            return { ok: true, json: async () => [] };
        };
        const result = await shippingDistanceService.resolveDeliveryDistance({
            address: "Dia chi chi tiet",
            wardName: "Phường Linh Xuân",
            districtName: "Thành Phố Thủ Đức",
            provinceName: "TP. Hồ Chí Minh",
            origin: { branchId: 1, wardName: "Phường Linh Xuân", districtName: "Thành Phố Thủ Đức", provinceName: "TP. Hồ Chí Minh" }
        });
        assert.equal(result.distanceKm, null);
        assert.equal(osrmCalls, 0);
    });

    it("TC-KAN204-ADMIN-TIMEOUT: timeout Nominatim thi khong goi OSRM", async () => {
        stubs.stub(shippingDistanceModel, "findByAddressKey", async () => null);
        let osrmCalls = 0;
        global.fetch = async (url) => {
            if (String(url).includes("router.project-osrm.org")) osrmCalls += 1;
            throw new Error("Timeout");
        };
        const result = await shippingDistanceService.resolveDeliveryDistance({
            address: "Dia chi chi tiet",
            wardName: "Phường Linh Xuân",
            districtName: "Thành Phố Thủ Đức",
            provinceName: "TP. Hồ Chí Minh",
            origin: { branchId: 1, wardName: "Phường Linh Xuân", districtName: "Thành Phố Thủ Đức", provinceName: "TP. Hồ Chí Minh" }
        });
        assert.equal(result.distanceKm, null);
        assert.equal(osrmCalls, 0);
    });

    function stubDistanceCache(keys) {
        stubs.stub(shippingDistanceModel, "findByAddressKey", async (addressKey) => {
            keys.lookups.push(addressKey);
            return null;
        });
        stubs.stub(shippingDistanceModel, "saveDistance", async ({ addressKey }) => {
            keys.saved.push(addressKey);
            return true;
        });
    }

    it("TC-KAN204-ADMIN-02: tu choi ket qua Nominatim sai phuong", async () => {
        stubs.stub(shippingDistanceModel, "findByAddressKey", async () => null);
        const calls = [];
        global.fetch = async (url) => {
            const target = String(url);
            calls.push(target);
            if (target.includes("nominatim")) {
                return {
                    ok: true,
                    json: async () => [{
                        lat: "10.7797456",
                        lon: "106.7574133",
                        display_name: "Phường Cát Lái, Thành phố Thủ Đức, Việt Nam",
                        address: { suburb: "Phường Cát Lái", city: "Thành phố Thủ Đức", country: "Việt Nam" }
                    }]
                };
            }
            throw new Error(`Unexpected outbound request: ${target}`);
        };

        const result = await shippingDistanceService.resolveDeliveryDistance({
            address: "223A Hoàng Diệu 2",
            wardName: "Phường Linh Trung",
            districtName: "Quận Thủ Đức",
            provinceName: "TP. Hồ Chí Minh",
            origin: {
                branchId: 1,
                address: "Địa chỉ chi tiết không được gửi",
                wardName: "Phường Linh Trung",
                districtName: "Quận Thủ Đức",
                provinceName: "TP. Hồ Chí Minh"
            }
        });

        assert.equal(result.distanceKm, null);
        assert.equal(calls.some((url) => url.includes("router.project-osrm.org")), false);
        assert.equal(calls.every((url) => !decodeURIComponent(url).includes("223A")), true);
    });

    it("TC-KAN204-03: khong origin thi khong doc cache, khong geocode va khong tinh khoang cach", async () => {
        const keys = { lookups: [], saved: [] };
        stubDistanceCache(keys);
        stubGeoFetch([]);

        const withoutOrigin = await shippingDistanceService.resolveDeliveryDistance({ address: DISTANCE.address });
        assert.deepEqual(withoutOrigin, {
            distanceKm: null,
            durationMin: null,
            source: null,
            isApproximate: false,
            customerLocation: null,
            originLocation: null
        });
        assert.deepEqual(keys, { lookups: [], saved: [] });
        assert.equal(await shippingDistanceService.resolveOriginPoint(null), null);
    });

    it("TC-KAN204-04: origin chi nhánh khac (Củ Chi) tinh km tu chi nhánh va cache key tach rieng", async () => {
        const keys = { lookups: [], saved: [] };
        stubDistanceCache(keys);
        const calls = [];
        stubGeoFetch(calls);

        const result = await shippingDistanceService.resolveDeliveryDistance({
            address: DISTANCE.address,
            wardName: "Phường Bến Nghé",
            districtName: "Quận 1",
            provinceName: "TP. Hồ Chí Minh",
            origin: { branchId: 7, address: "300 Du Lo Cu Chi", districtName: "Huyện Củ Chi", provinceName: "TP. Hồ Chí Minh" }
        });
        assert.equal(result.distanceKm, 35);
        assert.equal(keys.saved[0], legacyKey("branch:7|"));
        assert.equal(keys.lookups[0], keys.saved[0], "lookup dung cung key phan chi nhanh");
        const osrmCall = calls.find((url) => url.includes("router.project-osrm.org"));
        assert.ok(osrmCall.includes(`${CU_CHI_POINT.lng},${CU_CHI_POINT.lat};`), "OSRM phai xuat phat tu toa do chi nhánh");
        assert.equal(calls.some((url) => url.includes("nominatim") && decodeURIComponent(url).toLowerCase().includes("du lo cu chi")), false, "Nominatim khong duoc nhan dia chi chi tiet chi nhánh");

        // lan sau cung dia chi chi nhanh do: khong geocode origin lap lai (in-memory cache)
        const nominatimCallsBefore = calls.filter((url) => url.includes("q=300")).length;
        await shippingDistanceService.resolveDeliveryDistance({
            address: DISTANCE.address,
            wardName: "Phường Bến Nghé",
            districtName: "Quận 1",
            provinceName: "TP. Hồ Chí Minh",
            origin: { branchId: 7, address: "300 Du Lo Cu Chi", districtName: "Huyện Củ Chi", provinceName: "TP. Hồ Chí Minh" }
        });
        const nominatimCallsAfter = calls.filter((url) => url.includes("q=300")).length;
        assert.equal(nominatimCallsAfter, nominatimCallsBefore, "origin chi nhanh phai duoc cache in-memory");
    });

    it("TC-KAN204-05: geocode origin that bai thi khong fallback SHOP_ORIGIN va khong goi OSRM", async () => {
        const keys = { lookups: [], saved: [] };
        stubDistanceCache(keys);
        const calls = [];
        global.fetch = async (url) => {
            const target = String(url);
            calls.push(target);
            if (target.includes("nominatim")) {
                const q = decodeURIComponent(target.match(/q=([^&]*)/)[1]).toLowerCase();
                if (q.includes("quan 1") || q.includes("quận 1")) {
                    return { ok: true, json: async () => [{ lat: "10.7769", lon: "106.7009" }] };
                }
                return { ok: true, json: async () => [] };
            }
            if (target.includes("router.project-osrm.org")) {
                const startsFromCuChi = target.includes(`${CU_CHI_POINT.lng},${CU_CHI_POINT.lat}`);
                return { ok: true, json: async () => ({ routes: [{ distance: startsFromCuChi ? 40000 : 12000, duration: 900 }] }) };
            }
            throw new Error(`Unexpected outbound request: ${target}`);
        };

        const result = await shippingDistanceService.resolveDeliveryDistance({
            address: DISTANCE.address,
            origin: { branchId: 11, address: "400 Huyen That 11", districtName: null, provinceName: null }
        });
        assert.equal(result.distanceKm, null);
        assert.deepEqual(keys.saved, []);
        assert.equal(calls.some((url) => url.includes("router.project-osrm.org")), false);
    });
});

describe("KAN-204: calculateShippingFee nhan branchId noi thanh", () => {
    const INTERNAL_PAYLOAD = {
        provinceId: 202,
        toDistrictId: 3695,
        toWardCode: "90737",
        address: "77 Du Tan Lap 2, Thu Duc"
    };
    const FULL_POLICY = { freeThreshold: 250000, perKmFee: 5000, minFee: 15000 };

    function stubMasterDataAndPolicy() {
        process.env.GHN_TOKEN = "test-ghn-token";
        global.fetch = async (url) => {
            const target = String(url);
            if (target.includes("/master-data/province")) {
                return { ok: true, json: async () => ({ code: 200, data: [{ ProvinceID: 202, ProvinceName: "TP. Hồ Chí Minh", CountryID: 216, Code: "HCM" }] }) };
            }
            if (target.includes("/master-data/district")) {
                return { ok: true, json: async () => ({ code: 200, data: [{ DistrictID: 3695, DistrictName: "Thành phố Thủ Đức", ProvinceID: 202, Code: "TD" }] }) };
            }
            if (target.includes("/master-data/ward")) {
                return { ok: true, json: async () => ({ code: 200, data: [{ WardCode: "90737", WardName: "Phường Linh Chiểu", DistrictID: 3695 }] }) };
            }
            throw new Error(`Unexpected outbound request: ${target}`);
        };
        stubs.stub(storePolicyService, "getShippingPolicy", async () => FULL_POLICY);
    }

    const CU_CHI_BRANCH = {
        id: 7,
        address: "300 Du Lo Cu Chi",
        province_name: "TP. Hồ Chí Minh",
        district_name: "Huyện Củ Chi",
        ward_name: "Thị trấn Củ Chi",
        is_active: 1
    };

    it("TC-KAN204-06: branchId hop le -> origin duoc truyen xuong bo tinh khoang cach", async () => {
        stubMasterDataAndPolicy();
        stubs.stub(branchModel, "findById", async () => CU_CHI_BRANCH);
        let received = null;
        stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async (args) => {
            received = args;
            return { distanceKm: 35, durationMin: 40, source: "OSRM", isApproximate: false, customerLocation: null };
        });

        const quote = await ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000, branchId: 7 });
        assert.deepEqual(received.origin, {
            branchId: 7,
            address: CU_CHI_BRANCH.address,
            provinceName: CU_CHI_BRANCH.province_name,
            districtName: CU_CHI_BRANCH.district_name,
            wardName: CU_CHI_BRANCH.ward_name,
            lat: null,
            lng: null
        });
        assert.equal(quote.distanceKm, 35);
        assert.equal(quote.shippingFee, 175000);
    });

    it("TC-KAN204-07: khong branchId hoac chi nhánh khong hop le -> reject va khong tinh khoang cach", async () => {
        stubMasterDataAndPolicy();
        let branchLookups = 0;
        stubs.stub(branchModel, "findById", async () => {
            branchLookups += 1;
            return null;
        });
        const receivedArgs = [];
        stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async (args) => {
            receivedArgs.push(args);
            return { distanceKm: 12, durationMin: 15, source: "OSRM", isApproximate: false, customerLocation: null };
        });

        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000 }),
            (error) => error.statusCode === 400 && error.code === "BRANCH_NOT_AVAILABLE"
        );
        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000, branchId: "abc" }),
            (error) => error.statusCode === 400 && error.code === "BRANCH_NOT_AVAILABLE"
        );
        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000, branchId: 999 }),
            (error) => error.statusCode === 409 && error.code === "BRANCH_NOT_AVAILABLE"
        );

        assert.equal(receivedArgs.length, 0);
        assert.equal(branchLookups, 1, "chi tra cuu DB khi branchId la so nguyen duong");
    });

    it("TC-KAN204-08: chi nhánh inactive -> reject va khong tinh khoang cach", async () => {
        let distanceCalls = 0;
        stubs.stub(branchModel, "findById", async () => ({ id: 7, is_active: 0 }));
        stubs.stub(shippingDistanceService, "resolveDeliveryDistance", async () => {
            distanceCalls += 1;
            return { distanceKm: 12, durationMin: 15, source: "OSRM", isApproximate: false, customerLocation: null };
        });

        await assert.rejects(
            () => ghnService.calculateShippingFee({ ...INTERNAL_PAYLOAD, orderTotal: 120000, branchId: 7 }),
            (error) => error.statusCode === 409 && error.code === "BRANCH_NOT_AVAILABLE"
        );
        assert.equal(distanceCalls, 0);
    });
});
