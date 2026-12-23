import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import orderService from '../services/orderService';
import discountService from '../services/discountService';
import userService from '../services/userService';
import shippingService from '../services/shippingService';
import branchService from '../services/branchService';
import {
    getSavedShippingLocation,
    setSavedShippingLocation,
    composeFullAddress,
    resolveAddressToGhn
} from '../utils/addressHelper';
import { MapPinIcon, TruckIcon, CreditCardIcon, TagIcon, MaterialCommunityIcon } from './common/Icons';
import {
    calculateDiscountedUnitPrice,
    calculateSelectedItemsTotals,
    getPaymentMethodLabel
} from '../utils/pricing';
import LocationPinPicker from './LocationPinPicker';
import './Checkout.css';

function formatCurrency(amount) {
    return Number(amount || 0).toLocaleString('vi-VN') + ' đ';
}

function getPromotionScope(promo) {
    const scope = String(promo?.promotion_scope || promo?.promotionScope || '').trim().toUpperCase();
    if (scope === 'ORDER' || scope === 'SHIPPING') return scope;
    return String(promo?.code || '').trim().toUpperCase().startsWith('FREESHIP') ? 'SHIPPING' : 'ORDER';
}

function CheckoutPage({
    checkoutItems = [],
    onBackToCart,
    onContinueShopping,
    onViewOrders,
    currentUser = null,
    onOrderCompleted
}) {
    const items = useMemo(() => {
        if (Array.isArray(checkoutItems) && checkoutItems.length > 0) {
            return checkoutItems;
        }
        try {
            const guestCart = JSON.parse(localStorage.getItem('guestCart') || '[]');
            return Array.isArray(guestCart) ? guestCart.filter((it) => (Number(it.stock ?? 1) > 0)) : [];
        } catch {
            return [];
        }
    }, [checkoutItems]);

    const initialSavedLoc = getSavedShippingLocation();
    const initialAddress = initialSavedLoc?.address || currentUser?.address || '';

    const [form, setForm] = useState(() => ({
        fullName: initialSavedLoc?.fullName || currentUser?.fullName || currentUser?.full_name || '',
        phone: initialSavedLoc?.phone || currentUser?.phone || currentUser?.phoneNumber || currentUser?.phone_number || '',
        note: ''
    }));

    const [activeAddress, setActiveAddress] = useState(initialAddress);
    const [paymentMethod, setPaymentMethod] = useState('COD');
    const [couponInput, setCouponInput] = useState('');
    const [couponError, setCouponError] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState(null);
    const [appliedDiscount, setAppliedDiscount] = useState(0);
    const [shippingCouponInput, setShippingCouponInput] = useState('');
    const [shippingCouponError, setShippingCouponError] = useState('');
    const [appliedShippingCoupon, setAppliedShippingCoupon] = useState(null);
    const [appliedShippingDiscount, setAppliedShippingDiscount] = useState(0);
    const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
    const [isValidatingShippingCoupon, setIsValidatingShippingCoupon] = useState(false);
    const [availableDiscounts, setAvailableDiscounts] = useState([]);
    const [branches, setBranches] = useState([]);
    const [selectedBranchId, setSelectedBranchId] = useState('');
    const [isLoadingBranches, setIsLoadingBranches] = useState(true);
    const [branchLoadError, setBranchLoadError] = useState('');
    const [toast, setToast] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [successOrder, setSuccessOrder] = useState(null);
    const toastTimerRef = useRef(null);

    const [provinces, setProvinces] = useState([]);
    const [selectedProvinceId, setSelectedProvinceId] = useState(() => (initialSavedLoc?.provinceId ? String(initialSavedLoc.provinceId) : ''));
    const [selectedDistrictId, setSelectedDistrictId] = useState(() => (initialSavedLoc?.districtId ? String(initialSavedLoc.districtId) : ''));
    const [selectedWardCode, setSelectedWardCode] = useState(() => (initialSavedLoc?.wardCode ? String(initialSavedLoc.wardCode) : ''));
    const [streetAddress, setStreetAddress] = useState(() => (initialSavedLoc?.streetAddress || ''));
    const [isLoadingProvinces, setIsLoadingProvinces] = useState(true);

    const [shippingDetail, setShippingDetail] = useState(null);
    const [isLoadingFee, setIsLoadingFee] = useState(false);
    const [shippingError, setShippingError] = useState('');
    const [shippingRefreshKey, setShippingRefreshKey] = useState(0);

    const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
    const [addressEditMode, setAddressEditMode] = useState(false);
    const [tempAddress, setTempAddress] = useState({
        fullName: '',
        phone: '',
        provinceId: '',
        districtId: '',
        wardCode: '',
        streetAddress: '',
        isDefault: true
    });
    const [tempDistricts, setTempDistricts] = useState([]);
    const [tempWards, setTempWards] = useState([]);
    const [isLoadingTempDistricts, setIsLoadingTempDistricts] = useState(false);
    const [isLoadingTempWards, setIsLoadingTempWards] = useState(false);

    useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    }, []);

    const triggerToast = useCallback((message, type = 'info') => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ message, type });
        toastTimerRef.current = setTimeout(() => {
            setToast(null);
            toastTimerRef.current = null;
        }, 3200);
    }, []);

    useEffect(() => {
        let isCurrent = true;
        branchService.getPublicBranches()
            .then((response) => {
                if (!isCurrent) return;
                const payload = response?.data ?? response;
                const list = Array.isArray(payload) ? payload : payload?.data;
                const activeBranches = Array.isArray(list)
                    ? list.filter((branch) => Number(branch.is_active) === 1 && Number(branch.isDelete) !== 1)
                    : [];
                setBranches(activeBranches);
                setBranchLoadError(activeBranches.length ? '' : 'Hiện không có chi nhánh đang hoạt động để nhận đơn hàng.');
            })
            .catch(() => {
                if (!isCurrent) return;
                setBranches([]);
                setBranchLoadError('Không thể tải danh sách chi nhánh. Vui lòng thử tải lại trang.');
            })
            .finally(() => {
                if (isCurrent) setIsLoadingBranches(false);
            });
        return () => { isCurrent = false; };
    }, []);

    useEffect(() => {
        let isCurrent = true;
        discountService.getActiveDiscounts({ page: 1, limit: 10 })
            .then((res) => {
                if (!isCurrent) return;
                const list = Array.isArray(res) ? res : res?.discounts || [];
                setAvailableDiscounts(list);
            })
            .catch(() => {
                if (!isCurrent) return;
                setAvailableDiscounts([]);
            });
        return () => {
            isCurrent = false;
        };
    }, []);

    useEffect(() => {
        if (!activeAddress || provinces.length === 0 || (selectedProvinceId && selectedDistrictId && selectedWardCode)) {
            return undefined;
        }
        let isCurrent = true;
        resolveAddressToGhn(activeAddress, provinces, shippingService)
            .then((resolved) => {
                if (!isCurrent || !resolved?.provinceId || !resolved?.districtId || !resolved?.wardCode) return;
                const province = provinces.find((item) => String(item.provinceId) === String(resolved.provinceId));
                const fullAddress = resolved.fullAddress || composeFullAddress(
                    resolved.streetAddress,
                    resolved.wardName,
                    resolved.districtName,
                    province?.provinceName || resolved.provinceName
                );
                setSelectedProvinceId(String(resolved.provinceId));
                setSelectedDistrictId(String(resolved.districtId));
                setSelectedWardCode(String(resolved.wardCode));
                setStreetAddress(resolved.streetAddress || '');
                setSavedShippingLocation({
                    ...resolved,
                    address: fullAddress || activeAddress,
                    fullName: form.fullName,
                    phone: form.phone
                });
            })
            .catch((error) => {
                if (!isCurrent) return;
                triggerToast(error.message || 'Không thể tự nhận diện địa chỉ đã lưu. Vui lòng chọn địa chỉ từ danh sách.', 'warning');
            });
        return () => {
            isCurrent = false;
        };
    }, [activeAddress, provinces, selectedProvinceId, selectedDistrictId, selectedWardCode, form.fullName, form.phone, triggerToast]);

    useEffect(() => {
        let isCurrent = true;
        if (localStorage.getItem('accessToken')) {
            userService.getProfile()
                .then((res) => {
                    if (!isCurrent) return;
                    const profile = res.data || res;
                    if (profile) {
                        setForm((prev) => ({
                            fullName: prev.fullName || profile.fullName || profile.full_name || '',
                            phone: prev.phone || profile.phone || profile.phoneNumber || profile.phone_number || '',
                            note: prev.note
                        }));
                        if (profile.address) {
                            setActiveAddress((currentAddress) => currentAddress || profile.address);
                        }
                    }
                })
                .catch((error) => {
                    triggerToast(error.message || 'Không thể tải thông tin hồ sơ người nhận.', 'warning');
                });
        }
        return () => {
            isCurrent = false;
        };
    }, [triggerToast]);

    useEffect(() => {
        let isCurrent = true;
        shippingService.getProvinces()
            .then((res) => {
                if (!isCurrent) return;
                const list = res?.data || res || [];
                setProvinces(Array.isArray(list) ? list : []);
                setIsLoadingProvinces(false);

                const savedLoc = getSavedShippingLocation();

                if (savedLoc?.provinceId && savedLoc?.districtId && savedLoc?.wardCode) {
                    setSelectedProvinceId(String(savedLoc.provinceId));
                    setSelectedDistrictId(String(savedLoc.districtId));
                    setSelectedWardCode(String(savedLoc.wardCode));
                    setStreetAddress(savedLoc.streetAddress || '');
                }
            })
            .catch((err) => {
                if (!isCurrent) return;
                setProvinces([]);
                setIsLoadingProvinces(false);
                triggerToast(err.message || 'Không thể tải danh sách tỉnh/thành phố GHN.', 'error');
            });
        return () => {
            isCurrent = false;
        };
    }, [triggerToast]);

    const { selectedCount, subtotal } = useMemo(
        () => calculateSelectedItemsTotals(items),
        [items]
    );

    const estimatedWeightGrams = useMemo(() => {
        return Math.min(20000, Math.max(300, selectedCount * 350));
    }, [selectedCount]);

    const quoteAddress = activeAddress.trim();
    const parsedSelectedBranchId = Number(selectedBranchId);
    const hasValidSelectedBranch = Number.isInteger(parsedSelectedBranchId) && parsedSelectedBranchId > 0;
    const [customerPin, setCustomerPin] = useState(null);
    const addressAreaKey = `${selectedProvinceId}|${selectedDistrictId}|${selectedWardCode}`;
    const addressResetKey = `${addressAreaKey}|${quoteAddress}`;
    const previousAddressResetKeyRef = useRef(addressResetKey);

    useEffect(() => {
        if (previousAddressResetKeyRef.current === addressResetKey) return;
        previousAddressResetKeyRef.current = addressResetKey;
        setCustomerPin(null);
    }, [addressResetKey]);

    const customerPinKey = customerPin ? `${customerPin.lat},${customerPin.lng}` : 'auto';
    const shippingQuoteKey = `${hasValidSelectedBranch ? parsedSelectedBranchId : 'none'}|${selectedProvinceId}|${selectedDistrictId}|${selectedWardCode}|${quoteAddress}|${subtotal}|${estimatedWeightGrams}|${customerPinKey}|${shippingRefreshKey}`;
    const previousShippingQuoteKeyRef = useRef(shippingQuoteKey);

    useEffect(() => {
        if (previousShippingQuoteKeyRef.current === shippingQuoteKey) return;
        previousShippingQuoteKeyRef.current = shippingQuoteKey;
        setAppliedShippingCoupon(null);
        setAppliedShippingDiscount(0);
        setShippingCouponInput('');
        setShippingCouponError('');
    }, [shippingQuoteKey]);

    useEffect(() => {
        let isCurrent = true;
        Promise.resolve().then(() => {
            if (!isCurrent) return;
            setShippingDetail(null);
            setIsLoadingFee(false);
            setShippingError('');
        });

        if (!hasValidSelectedBranch) {
            return () => {
                isCurrent = false;
            };
        }

        if (!selectedProvinceId || !selectedDistrictId || !selectedWardCode) {
            Promise.resolve().then(() => {
                if (!isCurrent) return;
                setShippingDetail(null);
                setIsLoadingFee(false);
                setShippingError('');
            });
            return () => {
                isCurrent = false;
            };
        }

        Promise.resolve()
            .then(() => {
                if (!isCurrent) return;
                setIsLoadingFee(true);
                setShippingError('');
                return shippingService.calculateFee({
                    provinceId: Number(selectedProvinceId),
                    toDistrictId: Number(selectedDistrictId),
                    toWardCode: String(selectedWardCode),
                    orderTotal: subtotal,
                    weightInGrams: estimatedWeightGrams,
                    address: quoteAddress,
                    branchId: parsedSelectedBranchId,
                    ...(customerPin ? { customerLat: customerPin.lat, customerLng: customerPin.lng } : {})
                });
            })
            .then((res) => {
                if (!isCurrent) return;
                const data = res.data || res;
                setShippingDetail({ quoteKey: shippingQuoteKey, data });
                setShippingError('');
            })
            .catch((err) => {
                if (!isCurrent) return;
                setShippingDetail(null);
                setShippingError(err.message || 'Không thể tính phí vận chuyển GHN.');
            })
            .finally(() => {
                if (isCurrent) setIsLoadingFee(false);
            });
        return () => {
            isCurrent = false;
        };
    }, [selectedProvinceId, selectedDistrictId, selectedWardCode, quoteAddress, subtotal, estimatedWeightGrams, shippingRefreshKey, shippingQuoteKey, parsedSelectedBranchId, hasValidSelectedBranch, customerPin]);

    const isNonHcmAddress = useMemo(() => {
        if (selectedProvinceId) {
            return Number(selectedProvinceId) !== 202;
        }
        return false;
    }, [selectedProvinceId]);

    const currentShippingDetail = shippingDetail?.quoteKey === shippingQuoteKey ? shippingDetail.data : null;

    const displayDeliveryProvider = currentShippingDetail?.deliveryProvider
        || (isNonHcmAddress ? 'Giao Hàng Nhanh (GHN Express)' : 'Shop Shipper (Nội thành TP.HCM)');

    const displayDeliveryType = currentShippingDetail?.deliveryType
        || (isNonHcmAddress ? 'GHN' : 'INTERNAL');

    const displayEstimatedDelivery = currentShippingDetail?.estimatedDelivery
        || (isNonHcmAddress ? '2 - 4 ngày làm việc' : 'Giao nhanh trong 24 giờ');

    const rawShippingFee = currentShippingDetail?.shippingFee;
    const numericShippingFee = Number(rawShippingFee);
    const quotedShippingFee = rawShippingFee !== undefined
        && rawShippingFee !== null
        && Number.isFinite(numericShippingFee)
        && numericShippingFee >= 0
        ? numericShippingFee
        : null;
    const currentShippingFee = !hasValidSelectedBranch
        ? null
        : quotedShippingFee ?? (isNonHcmAddress ? 38000 : null);
    const customerShippingFee = currentShippingFee === null
        ? 0
        : Math.max(0, currentShippingFee - appliedShippingDiscount);
    const finalTotal = Math.max(0, subtotal - appliedDiscount + customerShippingFee);

    const internalQuote = currentShippingDetail?.deliveryType === 'INTERNAL' ? currentShippingDetail : null;
    const quotedDistanceKm = internalQuote?.distanceKm === null || internalQuote?.distanceKm === undefined
        ? NaN
        : Number(internalQuote.distanceKm);
    const distanceFeeNote = (() => {
        if (!internalQuote) return '';
        if (internalQuote.isFreeShipping) return `Miễn phí vì đơn đã đạt ${formatCurrency(internalQuote.freeThreshold)}.`;
        if (!Number.isFinite(quotedDistanceKm)) return 'Chưa xác định được vị trí giao hàng — vui lòng tìm hoặc chấm ghim trên bản đồ để tính phí.';
        const perKmFee = Number(internalQuote.perKmFee) || 0;
        const exactFee = Math.round(quotedDistanceKm * perKmFee);
        return `${quotedDistanceKm.toFixed(1)} km × ${formatCurrency(perKmFee)}/km = ${formatCurrency(exactFee)}.`;
    })();

    const handleApplyCoupon = useCallback(async (e, overrideCode, targetScope = 'ORDER') => {
        if (e && e.preventDefault) e.preventDefault();
        const isShipping = targetScope === 'SHIPPING';
        const currentInput = isShipping ? shippingCouponInput : couponInput;
        const code = (overrideCode || currentInput).trim().toUpperCase();
        const setError = isShipping ? setShippingCouponError : setCouponError;
        const setValidating = isShipping ? setIsValidatingShippingCoupon : setIsValidatingCoupon;
        if (!code) {
            const message = 'Vui lòng nhập mã khuyến mãi.';
            setError(message);
            triggerToast(message, 'warning');
            return;
        }
        if (subtotal <= 0) {
            const message = 'Đơn hàng không có sản phẩm để áp dụng mã.';
            setError(message);
            triggerToast(message, 'warning');
            return;
        }
        if (isShipping && (isLoadingFee || shippingError || quotedShippingFee === null)) {
            const message = 'Vui lòng chọn địa chỉ và chờ xác nhận phí ship trước khi áp dụng voucher.';
            setError(message);
            triggerToast(message, 'warning');
            return;
        }

        setValidating(true);
        try {
            const res = await discountService.validatePromotion({
                code,
                subtotal,
                ...(quotedShippingFee !== null ? { shippingFee: quotedShippingFee } : {})
            });
            const responseScope = res.promotion_scope || res.discount?.promotion_scope || 'ORDER';
            if (responseScope !== targetScope) {
                throw new Error(isShipping
                    ? 'Mã này giảm tiền hàng; hãy nhập mã vào mục voucher tiền hàng.'
                    : 'Mã này hỗ trợ phí ship; hãy nhập mã vào mục voucher phí ship.');
            }
            if (isShipping) {
                setAppliedShippingCoupon(res);
                setAppliedShippingDiscount(Number(res.discountAmount) || 0);
                setShippingCouponInput(code);
            } else {
                setAppliedCoupon(res);
                setAppliedDiscount(Number(res.discountAmount) || 0);
                setCouponInput(code);
            }
            setError('');
            triggerToast(res.message || `Áp dụng mã ${code} thành công: Giảm ${formatCurrency(res.discountAmount)}.`, 'success');
        } catch (err) {
            const message = err.message || 'Mã khuyến mãi không hợp lệ hoặc đã hết hạn.';
            if (isShipping) {
                setAppliedShippingCoupon(null);
                setAppliedShippingDiscount(0);
            } else {
                setAppliedCoupon(null);
                setAppliedDiscount(0);
            }
            setError(message);
            triggerToast(message, 'warning');
        } finally {
            setValidating(false);
        }
    }, [couponInput, shippingCouponInput, subtotal, isLoadingFee, shippingError, quotedShippingFee, triggerToast]);

    const handleRemoveCoupon = useCallback((scope = 'ORDER') => {
        if (scope === 'SHIPPING') {
            setAppliedShippingCoupon(null);
            setAppliedShippingDiscount(0);
            setShippingCouponInput('');
            setShippingCouponError('');
        } else {
            setAppliedCoupon(null);
            setAppliedDiscount(0);
            setCouponInput('');
            setCouponError('');
        }
        triggerToast('Đã gỡ mã khuyến mãi.', 'info');
    }, [triggerToast]);


    const handleChangeForm = useCallback((e) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
    }, []);

    const handleOpenAddressModal = useCallback(async () => {
        const pId = selectedProvinceId;
        const dId = selectedDistrictId;
        const wCode = selectedWardCode;

        setTempAddress({
            fullName: form.fullName || '',
            phone: form.phone || '',
            provinceId: pId,
            districtId: dId,
            wardCode: wCode,
            streetAddress,
            isDefault: true
        });

        if (pId) {
            setIsLoadingTempDistricts(true);
            try {
                const res = await shippingService.getDistricts(pId);
                const dList = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
                setTempDistricts(dList);
            } catch (err) {
                setTempDistricts([]);
                triggerToast(err.message || 'Không thể tải danh sách Quận/Huyện từ GHN.', 'error');
            } finally {
                setIsLoadingTempDistricts(false);
            }
        } else {
            setTempDistricts([]);
        }

        if (dId) {
            setIsLoadingTempWards(true);
            try {
                const res = await shippingService.getWards(dId);
                const wList = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
                setTempWards(wList);
            } catch (err) {
                setTempWards([]);
                triggerToast(err.message || 'Không thể tải danh sách Phường/Xã từ GHN.', 'error');
            } finally {
                setIsLoadingTempWards(false);
            }
        } else {
            setTempWards([]);
        }

        setAddressEditMode(!activeAddress);
        setIsAddressModalOpen(true);
    }, [selectedProvinceId, selectedDistrictId, selectedWardCode, streetAddress, form.fullName, form.phone, activeAddress, triggerToast]);

    const handleTempProvinceChange = useCallback(async (e) => {
        const pId = e.target.value;
        setTempAddress((prev) => ({
            ...prev,
            provinceId: pId,
            districtId: '',
            wardCode: ''
        }));
        setTempDistricts([]);
        setTempWards([]);
        if (pId) {
            setIsLoadingTempDistricts(true);
            try {
                const res = await shippingService.getDistricts(pId);
                const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
                setTempDistricts(list);
                if (list.length === 0) {
                    triggerToast('Không có danh sách Quận/Huyện khả dụng cho tỉnh thành này.', 'warning');
                }
            } catch (err) {
                setTempDistricts([]);
                triggerToast(err.message || 'Không thể tải danh sách Quận/Huyện từ GHN. Vui lòng thử lại.', 'error');
            } finally {
                setIsLoadingTempDistricts(false);
            }
        }
    }, [triggerToast]);

    const handleTempDistrictChange = useCallback(async (e) => {
        const dId = e.target.value;
        setTempAddress((prev) => ({
            ...prev,
            districtId: dId,
            wardCode: ''
        }));
        setTempWards([]);
        if (dId) {
            setIsLoadingTempWards(true);
            try {
                const res = await shippingService.getWards(dId);
                const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
                setTempWards(list);
                if (list.length === 0) {
                    triggerToast('Không có danh sách Phường/Xã khả dụng cho quận huyện này.', 'warning');
                }
            } catch (err) {
                setTempWards([]);
                triggerToast(err.message || 'Không thể tải danh sách Phường/Xã từ GHN. Vui lòng thử lại.', 'error');
            } finally {
                setIsLoadingTempWards(false);
            }
        }
    }, [triggerToast]);

    const tempPreviewAddress = useMemo(() => {
        const prov = provinces.find((p) => String(p.provinceId) === String(tempAddress.provinceId));
        const dist = tempDistricts.find((d) => String(d.districtId) === String(tempAddress.districtId));
        const ward = tempWards.find((w) => String(w.wardCode) === String(tempAddress.wardCode));
        return composeFullAddress(tempAddress.streetAddress, ward?.wardName, dist?.districtName, prov?.provinceName);
    }, [tempAddress, provinces, tempDistricts, tempWards]);

    const handleConfirmAddressModal = useCallback(async () => {
        if (!addressEditMode) {
            setIsAddressModalOpen(false);
            return;
        }

        const trimmedName = tempAddress.fullName.trim();
        if (!trimmedName) {
            triggerToast('Vui lòng nhập họ và tên người nhận.', 'warning');
            return;
        }

        const trimmedPhone = tempAddress.phone.trim();
        const phoneRegex = /(84|0[3|5|7|8|9])+([0-9]{8})\b/;
        if (!phoneRegex.test(trimmedPhone)) {
            triggerToast('Số điện thoại không hợp lệ (cần đúng 10 chữ số).', 'warning');
            return;
        }

        if (!tempAddress.provinceId) {
            triggerToast('Vui lòng chọn Tỉnh / Thành phố.', 'warning');
            return;
        }

        if (!tempAddress.districtId) {
            triggerToast('Vui lòng chọn Quận / Huyện.', 'warning');
            return;
        }

        if (!tempAddress.wardCode) {
            triggerToast('Vui lòng chọn Phường / Xã.', 'warning');
            return;
        }

        const trimmedStreet = tempAddress.streetAddress.trim();
        if (!trimmedStreet) {
            triggerToast('Vui lòng nhập số nhà, tên đường chi tiết.', 'warning');
            return;
        }

        const prov = provinces.find((p) => String(p.provinceId) === String(tempAddress.provinceId));
        const dist = tempDistricts.find((d) => String(d.districtId) === String(tempAddress.districtId));
        const ward = tempWards.find((w) => String(w.wardCode) === String(tempAddress.wardCode));
        const fullAddr = composeFullAddress(trimmedStreet, ward?.wardName, dist?.districtName, prov?.provinceName);

        setForm((prev) => ({
            ...prev,
            fullName: trimmedName,
            phone: trimmedPhone
        }));

        setActiveAddress(fullAddr);
        setSelectedProvinceId(String(tempAddress.provinceId));
        setSelectedDistrictId(String(tempAddress.districtId));
        setSelectedWardCode(String(tempAddress.wardCode));
        setStreetAddress(trimmedStreet);

        const locationMeta = {
            provinceId: Number(tempAddress.provinceId),
            provinceName: prov?.provinceName || '',
            districtId: Number(tempAddress.districtId),
            districtName: dist?.districtName || '',
            wardCode: String(tempAddress.wardCode),
            wardName: ward?.wardName || '',
            streetAddress: trimmedStreet,
            address: fullAddr,
            fullName: trimmedName,
            phone: trimmedPhone
        };

        let defaultAddressError = '';
        if (tempAddress.isDefault) {
            if (localStorage.getItem('accessToken')) {
                try {
                    await userService.updateProfile({
                        fullName: trimmedName,
                        phoneNumber: trimmedPhone,
                        address: fullAddr
                    });
                    setSavedShippingLocation(locationMeta);
                } catch (err) {
                    defaultAddressError = err.message || 'Không thể lưu địa chỉ mặc định vào hồ sơ.';
                }
            } else {
                setSavedShippingLocation(locationMeta);
            }
        }

        setIsAddressModalOpen(false);
        triggerToast(defaultAddressError || 'Cập nhật địa chỉ nhận hàng thành công.', defaultAddressError ? 'error' : 'success');
    }, [addressEditMode, tempAddress, provinces, tempDistricts, tempWards, triggerToast]);

    const handlePlaceOrder = async (e) => {
        e.preventDefault();

        if (items.length === 0) {
            triggerToast('Không có sản phẩm nào trong đơn hàng.', 'warning');
            return;
        }

        const selectedBranch = branches.find((branch) => Number(branch.id) === Number(selectedBranchId));
        if (isLoadingBranches || !selectedBranch) {
            triggerToast(branchLoadError || 'Vui lòng chọn chi nhánh đang hoạt động để xử lý đơn hàng.', 'warning');
            return;
        }

        if (!form.fullName.trim()) {
            triggerToast('Vui lòng nhập họ tên người nhận.', 'warning');
            return;
        }

        const phoneTrimmed = form.phone.trim();
        const phoneRegex = /(84|0[3|5|7|8|9])+([0-9]{8})\b/;
        if (!phoneRegex.test(phoneTrimmed)) {
            triggerToast('Số điện thoại nhận hàng không hợp lệ (cần đúng 10 chữ số).', 'warning');
            return;
        }

        if (!activeAddress || activeAddress.trim().length < 5) {
            triggerToast('Vui lòng thiết lập địa chỉ nhận hàng.', 'warning');
            handleOpenAddressModal();
            return;
        }

        let finalDistrictId = selectedDistrictId;
        let finalWardCode = selectedWardCode;
        let finalProvinceId = selectedProvinceId;
        let finalStreetAddress = streetAddress;
        let resolvedAddress = null;

        if (!finalProvinceId || !finalDistrictId || !finalWardCode || !finalStreetAddress.trim()) {
            resolvedAddress = await resolveAddressToGhn(activeAddress, provinces, shippingService);
            if (resolvedAddress?.provinceId && resolvedAddress?.districtId && resolvedAddress?.wardCode && resolvedAddress?.streetAddress) {
                finalDistrictId = String(resolvedAddress.districtId);
                finalWardCode = String(resolvedAddress.wardCode);
                finalProvinceId = String(resolvedAddress.provinceId);
                finalStreetAddress = resolvedAddress.streetAddress;
                setSelectedProvinceId(finalProvinceId);
                setSelectedDistrictId(finalDistrictId);
                setSelectedWardCode(finalWardCode);
                setStreetAddress(finalStreetAddress);
            } else {
                triggerToast('Vui lòng chọn đầy đủ Tỉnh/Thành, Quận/Huyện, Phường/Xã và địa chỉ cụ thể.', 'warning');
                handleOpenAddressModal();
                return;
            }
        }

        if (isLoadingFee || shippingError || quotedShippingFee === null) {
            triggerToast(shippingError || (isLoadingFee
                ? 'Đang cập nhật phí vận chuyển, vui lòng chờ trong giây lát.'
                : 'Chưa thể xác nhận phí vận chuyển. Vui lòng kiểm tra lại địa chỉ.'), 'warning');
            return;
        }

        if (!localStorage.getItem('accessToken')) {
            triggerToast('Vui lòng đăng nhập tài khoản trước khi đặt hàng.', 'warning');
            return;
        }

        setIsSubmitting(true);

        const orderPayload = {
            branchId: Number(selectedBranchId),
            receiverName: form.fullName.trim(),
            recipientName: form.fullName.trim(),
            fullName: form.fullName.trim(),
            phone: phoneTrimmed,
            phoneNumber: phoneTrimmed,
            address: resolvedAddress?.fullAddress || activeAddress.trim(),
            delivery_type: displayDeliveryType,
            provinceId: Number(finalProvinceId),
            toDistrictId: Number(finalDistrictId),
            toWardCode: String(finalWardCode),
            expectedShippingFee: quotedShippingFee,
            ...(customerPin ? { customerLat: customerPin.lat, customerLng: customerPin.lng } : {}),
            note: form.note.trim() || undefined,
            paymentMethod,
            productCouponCode: appliedCoupon?.discount?.code || (appliedCoupon ? couponInput.trim().toUpperCase() : undefined),
            shippingCouponCode: appliedShippingCoupon?.discount?.code || (appliedShippingCoupon ? shippingCouponInput.trim().toUpperCase() : undefined),
            selectedBookIds: items.map((it) => it.bookId || it.book_id || it.id),
            items: items.map((it) => ({
                bookId: it.bookId || it.book_id || it.id,
                quantity: it.quantity,
                price: it.price,
                expectedUnitPrice: it.unitPrice ?? Math.round((Number(it.price) || 0) * (100 - (Number(it.effectiveDiscount ?? it.discount) || 0)) / 100),
            }))
        };

        try {
            const res = await orderService.createOrder(orderPayload);
            const created = res.data || res;

            if (onOrderCompleted) {
                onOrderCompleted(items);
            }

            const paymentUrl = created.paymentUrl || created.payUrl || created.pay_url;
            if (paymentMethod === 'VNPAY' && paymentUrl) {
                window.location.href = paymentUrl;
                return;
            }

            const orderCode = created.id || created.orderId || 'SERN-ORDER';
            const createdTotal = Number(created.total);
            if (paymentMethod === 'VNPAY') {
                triggerToast(`Đơn ${orderCode} đã tạo nhưng chưa nhận được liên kết VNPAY. Vui lòng mở lịch sử đơn hàng để thanh toán.`, 'error');
                return;
            }
            if (!Number.isFinite(createdTotal) || createdTotal < 0) {
                triggerToast(`Đơn ${orderCode} đã tạo nhưng phản hồi tổng tiền không hợp lệ. Vui lòng kiểm tra lịch sử đơn hàng.`, 'error');
                return;
            }

            setSuccessOrder({
                orderCode,
                fullName: form.fullName.trim(),
                phone: phoneTrimmed,
                address: activeAddress.trim(),
                total: createdTotal,
                paymentMethod: getPaymentMethodLabel(paymentMethod, 'checkout'),
                ghnCode: created.ghnCode || created.ghn_code || null
            });
        } catch (err) {
            if (err.status === 409 && err.response?.data?.code === 'CART_PRICE_CHANGED') {
                triggerToast(err.message || 'Giá sản phẩm đã thay đổi. Đơn chưa được tạo; vui lòng quay lại giỏ hàng để xác nhận giá mới.', 'warning');
            } else if (err.response?.data?.code === 'BRANCH_NOT_AVAILABLE') {
                triggerToast(err.message || 'Chi nhánh đã ngừng hoạt động. Vui lòng chọn lại chi nhánh.', 'warning');
            } else if (err.status === 409) {
                setShippingDetail(null);
                setIsLoadingFee(true);
                setShippingRefreshKey((current) => current + 1);
                triggerToast(err.message || 'Phí vận chuyển đã thay đổi. Vui lòng kiểm tra lại trước khi đặt hàng.', 'warning');
            } else if (err.status === 400) {
                const errorMessage = String(err.message || '');
                const isAddressError = ['Tỉnh/Thành', 'Quận/Huyện', 'Phường/Xã', 'địa chỉ', 'GHN'].some((keyword) => errorMessage.includes(keyword));
                if (isAddressError) {
                    setShippingDetail(null);
                    triggerToast(errorMessage || 'Địa chỉ giao hàng không hợp lệ. Vui lòng chọn lại địa chỉ từ danh sách GHN.', 'warning');
                    handleOpenAddressModal();
                } else {
                    triggerToast(errorMessage || 'Dữ liệu đặt hàng không hợp lệ, vui lòng kiểm tra lại.', 'warning');
                }
            } else {
                triggerToast(err.message || 'Không thể tạo đơn hàng, vui lòng thử lại.', 'error');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    if (items.length === 0 && !successOrder) {
        return (
            <div className="checkout-page-wrapper">
                <div className="checkout-container">
                    <div className="checkout-empty-state">
                        <div className="checkout-empty-icon"><MaterialCommunityIcon name="cart" size={38} /></div>
                        <h2 className="checkout-empty-title">Không có sản phẩm nào để thanh toán</h2>
                        <p className="checkout-empty-text">Vui lòng quay lại giỏ hàng và tích chọn các cuốn sách bạn muốn mua trước khi tiếp tục.</p>
                        <button
                            type="button"
                            className="checkout-empty-btn"
                            onClick={onBackToCart}
                        >
                            Quay lại giỏ hàng
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="checkout-page-wrapper">
            {toast && (
                <div className="cart-toast-container">
                    <div className={`cart-toast ${toast.type}`}>
                        <span>{toast.message}</span>
                    </div>
                </div>
            )}

            <div className="checkout-container">
                <div className="checkout-header-section">
                    <h1 className="checkout-page-title">Xác nhận & Đặt hàng</h1>
                    <button
                        type="button"
                        className="checkout-back-link"
                        onClick={onBackToCart}
                    >
                        ← Quay lại giỏ hàng
                    </button>
                </div>

                <div className="checkout-layout">
                    <div className="checkout-main-content">
                        <form onSubmit={handlePlaceOrder}>
                            <div className="checkout-section-card">
                                <h2 className="checkout-section-title">
                                    <MapPinIcon size={18} style={{ color: '#0088a9' }} />
                                    <span>1. Thông tin giao hàng</span>
                                </h2>
                                <div className="checkout-form-grid">
                                    <div className="checkout-form-group">
                                        <label className="checkout-label">
                                            Họ và tên người nhận <span className="required">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            name="fullName"
                                            maxLength={100}
                                            className="checkout-input"
                                            placeholder="Ví dụ: Nguyễn Văn A"
                                            value={form.fullName}
                                            onChange={handleChangeForm}
                                        />
                                    </div>
                                </div>

                                <div className="checkout-address-section-body">
                                    {activeAddress ? (
                                        <div className="checkout-default-address-card">
                                            <div className="checkout-default-address-meta">
                                                <div className="checkout-address-user-line">
                                                    <span className="checkout-address-recipient-name">{form.fullName || 'Người nhận'}</span>
                                                    <span className="checkout-address-separator">|</span>
                                                    <span className="checkout-address-recipient-phone">{form.phone || 'Chưa có SĐT'}</span>
                                                    <span className="checkout-default-badge">Mặc định</span>
                                                </div>
                                                <div className="checkout-address-detail-line">
                                                    <MapPinIcon size={16} className="checkout-address-pin-icon" />
                                                    <span className="checkout-default-text">{activeAddress}</span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                className="checkout-change-address-btn"
                                                onClick={handleOpenAddressModal}
                                            >
                                                Thay đổi
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="checkout-no-address-box">
                                            <p style={{ color: '#64748b', margin: '0 0 10px' }}>
                                                Bạn chưa có địa chỉ nhận hàng cho đơn này. Vui lòng thiết lập địa chỉ để giao hàng.
                                            </p>
                                            <button
                                                type="button"
                                                className="checkout-add-address-btn"
                                                onClick={handleOpenAddressModal}
                                            >
                                                + Thêm địa chỉ nhận hàng
                                            </button>
                                        </div>
                                    )}

                                    <div className="checkout-note-group">
                                        <label className="checkout-label">Ghi chú cho shipper (Tùy chọn)</label>
                                        <textarea
                                            name="note"
                                            maxLength={500}
                                            className="checkout-textarea"
                                            placeholder="Ví dụ: Giao giờ hành chính, gọi trước khi giao..."
                                            value={form.note}
                                            onChange={handleChangeForm}
                                            rows={2}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="checkout-section-card" style={{ marginTop: '24px' }}>
                                <h2 className="checkout-section-title">
                                    <MapPinIcon size={18} style={{ color: '#0088a9' }} />
                                    <span>2. Chi nhánh xử lý đơn hàng</span>
                                </h2>
                                <div className="checkout-form-group">
                                    <label className="checkout-label" htmlFor="checkout-branch">Chi nhánh <span className="required">*</span></label>
                                    <select
                                        id="checkout-branch"
                                        className="checkout-select"
                                        value={selectedBranchId}
                                        onChange={(event) => setSelectedBranchId(event.target.value)}
                                        disabled={isLoadingBranches || branches.length === 0 || isSubmitting}
                                        required
                                    >
                                        <option value="">{isLoadingBranches ? 'Đang tải chi nhánh...' : '-- Chọn chi nhánh --'}</option>
                                        {branches.map((branch) => (
                                            <option key={branch.id} value={branch.id}>
                                                {branch.name} ({branch.code}){branch.address ? ` — ${branch.address}` : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <p className="checkout-branch-stock-note">
                                        Tồn kho của từng sản phẩm được máy chủ xác minh khi đặt hàng; chọn chi nhánh chưa đảm bảo sản phẩm còn hàng.
                                    </p>
                                    {branchLoadError && <p className="checkout-field-error" role="alert">{branchLoadError}</p>}
                                </div>
                            </div>

                            <div className="checkout-section-card" style={{ marginTop: '24px' }}>
                                <h2 className="checkout-section-title">
                                    <TruckIcon size={18} style={{ color: '#0088a9' }} />
                                    <span>3. Phương thức vận chuyển</span>
                                </h2>
                                <div className="shipping-option-box">
                                    <div className="shipping-option-info">
                                        <div className="shipping-title-row">
                                            <span className="shipping-title">{displayDeliveryProvider}</span>
                                            {displayDeliveryType === 'INTERNAL' && (
                                                <span className="shipping-badge-internal">Nội thành 24h</span>
                                            )}
                                            {displayDeliveryType === 'GHN' && (
                                                <span className="shipping-badge-ghn">GHN Express</span>
                                            )}
                                        </div>
                                        <span className="shipping-subtitle">Thời gian giao dự kiến: {displayEstimatedDelivery}</span>
                                    </div>
                                    <div>
                                        {!hasValidSelectedBranch ? (
                                            <span className="shipping-loading-text">Vui lòng chọn chi nhánh để tính phí vận chuyển.</span>
                                        ) : shippingError ? (
                                            <span style={{ color: '#b42318' }}>{shippingError}</span>
                                        ) : isLoadingFee ? (
                                            <span className="shipping-loading-text">Đang tính cước...</span>
                                        ) : currentShippingFee === null ? (
                                            <span className="shipping-loading-text">Chưa thể tính</span>
                                        ) : currentShippingFee === 0 ? (
                                            <span className="shipping-free-tag">Miễn phí</span>
                                        ) : (
                                            <span className="shipping-price-tag">{formatCurrency(currentShippingFee)}</span>
                                        )}
                                    </div>
                                </div>
                                {displayDeliveryType === 'INTERNAL' && Number(selectedProvinceId) === 202 && hasValidSelectedBranch && (
                                    <div style={{ marginTop: '14px' }}>
                                        <p style={{ margin: '0 0 8px', fontSize: '13px', fontWeight: 600, color: '#24292f' }}>
                                            Ghim vị trí giao hàng trên bản đồ (kéo chấm đỏ hoặc bấm lên bản đồ để tính đúng km)
                                        </p>
                                        <LocationPinPicker
                                            value={customerPin || internalQuote?.customerLocation || null}
                                            origin={internalQuote?.originLocation || null}
                                            onChange={setCustomerPin}
                                            editable={!isSubmitting}
                                            height={420}
                                            pinLabel="Vị trí giao hàng"
                                            originLabel="Chi nhánh giao hàng"
                                            autoSearchQuery={internalQuote && !isLoadingFee && !customerPin && !internalQuote?.customerLocation ? activeAddress : ''}
                                            helperText={customerPin
                                                ? `Đã ghim vị trí giao hàng (không thay đổi địa chỉ chữ đã nhập). ${distanceFeeNote}`
                                                : (distanceFeeNote || 'Bấm hoặc kéo chấm đỏ đến đúng vị trí nhận hàng để cập nhật phí vận chuyển.')}
                                        />
                                    </div>
                                )}
                            </div>

                            <div className="checkout-section-card" style={{ marginTop: '24px' }}>
                                <h2 className="checkout-section-title">
                                    <CreditCardIcon size={18} style={{ color: '#0088a9' }} />
                                    <span>4. Phương thức thanh toán</span>
                                </h2>
                                <div className="payment-options-list">
                                    <label className={`payment-option-label ${paymentMethod === 'COD' ? 'selected' : ''}`}>
                                        <input
                                            type="radio"
                                            name="paymentMethod"
                                            value="COD"
                                            checked={paymentMethod === 'COD'}
                                            onChange={() => setPaymentMethod('COD')}
                                            className="payment-radio"
                                        />
                                        <div className="payment-option-text">
                                            <span className="payment-title">Thanh toán khi nhận hàng (COD)</span>
                                            <span className="payment-desc">
                                                Thanh toán bằng tiền mặt trực tiếp cho nhân viên bưu tá khi nhận kiện sách.
                                            </span>
                                        </div>
                                    </label>

                                    <label className={`payment-option-label ${paymentMethod === 'VNPAY' ? 'selected' : ''}`}>
                                        <input
                                            type="radio"
                                            name="paymentMethod"
                                            value="VNPAY"
                                            checked={paymentMethod === 'VNPAY'}
                                            onChange={() => setPaymentMethod('VNPAY')}
                                            className="payment-radio"
                                        />
                                        <div className="payment-option-text">
                                            <span className="payment-title">Cổng thanh toán VNPAY / QR Code</span>
                                            <span className="payment-desc">
                                                Hỗ trợ quét mã QR ngân hàng, thẻ ATM nội địa và thẻ quốc tế Visa/MasterCard.
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </form>
                    </div>

                    <div className="checkout-sidebar">
                        <div className="checkout-summary-card">
                            <h3 className="checkout-summary-title">Đơn hàng ({selectedCount} cuốn)</h3>

                            <div className="checkout-items-list">
                                {items.map((item, idx) => {
                                    const unitPrice = Number.isFinite(Number(item.unitPrice))
                                        ? Number(item.unitPrice)
                                        : calculateDiscountedUnitPrice(item.price, item.effectiveDiscount ?? item.discount);
                                    const isFlashSale = Boolean(item.flashSaleActive);
                                    const flashSaleDiscount = Number(item.flashSaleDiscount ?? item.effectiveDiscount ?? item.discount) || 0;
                                    const hasDiscount = isFlashSale || flashSaleDiscount > 0;
                                    const qty = Number(item.quantity || 1);
                                    const itemTotal = unitPrice * qty;
                                    return (
                                        <div key={item.bookId || item.id || idx} className="checkout-item-row">
                                            <img
                                                src={item.image || 'https://placehold.co/48x64/f1f5f9/94a3b8?text=Book'}
                                                alt={item.title}
                                                className="checkout-item-thumb"
                                            />
                                            <div className="checkout-item-info">
                                                <h4 className="checkout-item-title">{item.title}</h4>
                                                <div className="checkout-item-meta">
                                                    {isFlashSale && <span className="checkout-flash-sale-badge">Flash Sale −{flashSaleDiscount}%</span>}
                                                    <span className={hasDiscount ? 'checkout-item-current-price sale' : 'checkout-item-current-price'}>
                                                        {formatCurrency(unitPrice)} × {qty}
                                                    </span>
                                                    {hasDiscount && <span className="checkout-item-original-price">Giá gốc {formatCurrency(item.price)}</span>}
                                                </div>
                                            </div>
                                            <div className="checkout-item-price">
                                                {formatCurrency(itemTotal)}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="checkout-promotion-section">
                                <h4>Voucher giảm tiền hàng</h4>
                                {appliedCoupon ? (
                                    <div className="applied-coupon-card">
                                        <div className="applied-coupon-info">
                                            <span className="applied-coupon-badge"><TagIcon size={13} /><span>{appliedCoupon.discount?.code || couponInput}</span></span>
                                            <span className="applied-coupon-text">-{formatCurrency(appliedDiscount)} tiền hàng</span>
                                        </div>
                                        <button type="button" className="remove-coupon-btn" onClick={() => handleRemoveCoupon('ORDER')} title="Hủy mã giảm tiền hàng">×</button>
                                    </div>
                                ) : (
                                    <>
                                        <form onSubmit={(e) => handleApplyCoupon(e, undefined, 'ORDER')} className="coupon-section">
                                            <input type="text" placeholder="Nhập mã giảm tiền hàng" value={couponInput} maxLength={50} className="coupon-input" onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); if (couponError) setCouponError(''); }} />
                                            <button type="submit" className="coupon-btn" disabled={isValidatingCoupon || !couponInput.trim()}>{isValidatingCoupon ? 'Đang kiểm tra...' : 'Áp dụng'}</button>
                                        </form>
                                        {couponError && <div className="coupon-error" role="alert">{couponError}</div>}
                                    </>
                                )}
                                {!appliedCoupon && availableDiscounts.some((promo) => getPromotionScope(promo) === 'ORDER') && (
                                    <div className="checkout-avail-promo-section">
                                        <div className="checkout-avail-promo-title">Mã tiền hàng gợi ý:</div>
                                        <div className="checkout-avail-promo-list">
                                            {availableDiscounts.filter((promo) => getPromotionScope(promo) === 'ORDER').map((promo) => (
                                                <button type="button" key={promo.id} className="checkout-promo-chip" onClick={(e) => handleApplyCoupon(e, promo.code, 'ORDER')}>
                                                    <span className="checkout-promo-chip-code">{promo.code}</span>
                                                    <span className="checkout-promo-chip-desc">{promo.discount_type === 'PERCENT' ? `-${promo.value}%` : `-${formatCurrency(promo.value)}`}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="checkout-promotion-section">
                                <h4>Voucher hỗ trợ phí ship</h4>
                                {appliedShippingCoupon ? (
                                    <div className="applied-coupon-card">
                                        <div className="applied-coupon-info">
                                            <span className="applied-coupon-badge"><TagIcon size={13} /><span>{appliedShippingCoupon.discount?.code || shippingCouponInput}</span></span>
                                            <span className="applied-coupon-text">-{formatCurrency(appliedShippingDiscount)} phí ship</span>
                                        </div>
                                        <button type="button" className="remove-coupon-btn" onClick={() => handleRemoveCoupon('SHIPPING')} title="Hủy voucher phí ship">×</button>
                                    </div>
                                ) : (
                                    <>
                                        <form onSubmit={(e) => handleApplyCoupon(e, undefined, 'SHIPPING')} className="coupon-section">
                                            <input type="text" placeholder="Chọn địa chỉ để áp dụng voucher ship" value={shippingCouponInput} maxLength={50} className="coupon-input" onChange={(e) => { setShippingCouponInput(e.target.value.toUpperCase()); if (shippingCouponError) setShippingCouponError(''); }} />
                                            <button type="submit" className="coupon-btn" disabled={isValidatingShippingCoupon || !shippingCouponInput.trim() || isLoadingFee || quotedShippingFee === null}>{isValidatingShippingCoupon ? 'Đang kiểm tra...' : 'Áp dụng'}</button>
                                        </form>
                                        {shippingCouponError && <div className="coupon-error" role="alert">{shippingCouponError}</div>}
                                    </>
                                )}
                                {!appliedShippingCoupon && availableDiscounts.some((promo) => getPromotionScope(promo) === 'SHIPPING') && (
                                    <div className="checkout-avail-promo-section">
                                        <div className="checkout-avail-promo-title">Mã ship gợi ý:</div>
                                        <div className="checkout-avail-promo-list">
                                            {availableDiscounts.filter((promo) => getPromotionScope(promo) === 'SHIPPING').map((promo) => (
                                                <button type="button" key={promo.id} className="checkout-promo-chip" disabled={isLoadingFee || quotedShippingFee === null} onClick={(e) => handleApplyCoupon(e, promo.code, 'SHIPPING')}>
                                                    <span className="checkout-promo-chip-code">{promo.code}</span>
                                                    <span className="checkout-promo-chip-desc">-{formatCurrency(promo.value)}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>


                            <div className="checkout-calc-list">
                                <div className="checkout-calc-row">
                                    <span>Tạm tính tiền sách:</span>
                                    <span className="checkout-calc-val">{formatCurrency(subtotal)}</span>
                                </div>
                                <div className="checkout-calc-row">
                                    <span>Phí giao hàng:</span>
                                    <span className="checkout-calc-val">
                                        {!hasValidSelectedBranch
                                            ? 'Vui lòng chọn chi nhánh để tính phí vận chuyển.'
                                            : shippingError
                                                ? 'Chưa thể tính'
                                                : isLoadingFee
                                                    ? 'Đang tính...'
                                                    : currentShippingFee === null
                                                        ? 'Chưa thể tính'
                                                        : formatCurrency(currentShippingFee)}
                                    </span>
                                </div>
                                {distanceFeeNote && (
                                    <p className="checkout-calc-hint">
                                        {distanceFeeNote}
                                        {internalQuote?.isDistanceApproximate && <span className="checkout-calc-hint-badge">Vị trí gần đúng</span>}
                                    </p>
                                )}
                                {appliedDiscount > 0 && (
                                    <div className="checkout-calc-row discount-row">
                                        <span>Voucher tiền hàng ({appliedCoupon?.discount?.code || couponInput}):</span>
                                        <span className="checkout-calc-val">-{formatCurrency(appliedDiscount)}</span>
                                    </div>
                                )}
                                {appliedShippingDiscount > 0 && (
                                    <div className="checkout-calc-row discount-row">
                                        <span>Voucher phí ship ({appliedShippingCoupon?.discount?.code || shippingCouponInput}):</span>
                                        <span className="checkout-calc-val">-{formatCurrency(appliedShippingDiscount)}</span>
                                    </div>
                                )}
                                <div className="checkout-divider" />
                                <div className="checkout-calc-row total-row">
                                    <span>Tổng thanh toán:</span>
                                    <span className="checkout-total-val">
                                        {formatCurrency(finalTotal)}
                                    </span>
                                </div>
                            </div>

                            <button
                                type="button"
                                className="checkout-submit-btn"
                                disabled={isSubmitting || isLoadingFee || Boolean(shippingError) || isLoadingBranches || branches.length === 0}
                                onClick={handlePlaceOrder}
                            >
                                {isSubmitting ? 'Đang xử lý đơn...' : isLoadingFee ? 'Đang tính cước...' : 'Xác nhận đặt hàng'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {isAddressModalOpen && (
                <div className="checkout-modal-overlay">
                    <div className="checkout-address-modal-content">
                        <div className="checkout-address-modal-header">
                            <h3 className="checkout-address-modal-title">Địa chỉ của tôi</h3>
                            <button
                                type="button"
                                className="checkout-address-modal-close-btn"
                                onClick={() => setIsAddressModalOpen(false)}
                            >
                                ×
                            </button>
                        </div>

                        <div className="checkout-address-modal-body">
                            {!addressEditMode && activeAddress ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                    <div className="checkout-saved-address-item active">
                                        <input
                                            type="radio"
                                            className="checkout-saved-address-radio"
                                            checked
                                            readOnly
                                        />
                                        <div className="checkout-saved-address-info">
                                            <div className="checkout-address-user-line">
                                                <span className="checkout-address-recipient-name">{form.fullName || 'Người nhận'}</span>
                                                <span className="checkout-address-separator">|</span>
                                                <span className="checkout-address-recipient-phone">{form.phone || 'Chưa có SĐT'}</span>
                                                <span className="checkout-default-badge">Mặc định</span>
                                            </div>
                                            <div className="checkout-address-detail-line">
                                                <MapPinIcon size={16} className="checkout-address-pin-icon" />
                                                <span>{activeAddress}</span>
                                            </div>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        className="checkout-change-address-btn"
                                        style={{ alignSelf: 'flex-start', marginTop: '6px' }}
                                        onClick={() => setAddressEditMode(true)}
                                    >
                                        + Chỉnh sửa / Nhập địa chỉ mới
                                    </button>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                    <div className="checkout-address-form-grid">
                                        <div className="checkout-select-group">
                                            <label className="checkout-sublabel">Họ và tên người nhận *</label>
                                            <input
                                                type="text"
                                                className="checkout-input"
                                                value={tempAddress.fullName}
                                                maxLength={100}
                                                placeholder="Ví dụ: Nguyễn Văn A"
                                                onChange={(e) => setTempAddress((prev) => ({ ...prev, fullName: e.target.value }))}
                                            />
                                        </div>

                                        <div className="checkout-select-group">
                                            <label className="checkout-sublabel">Số điện thoại nhận hàng *</label>
                                            <input
                                                type="tel"
                                                className="checkout-input"
                                                value={tempAddress.phone}
                                                maxLength={20}
                                                placeholder="Ví dụ: 0912345678"
                                                onChange={(e) => setTempAddress((prev) => ({ ...prev, phone: e.target.value }))}
                                            />
                                        </div>
                                    </div>

                                    <div className="checkout-cascading-address-grid">
                                        <div className="checkout-select-group">
                                            <label className="checkout-sublabel">Tỉnh / Thành phố *</label>
                                            <select
                                                className="checkout-select"
                                                value={tempAddress.provinceId}
                                                onChange={handleTempProvinceChange}
                                                disabled={isLoadingProvinces}
                                            >
                                                <option value="">-- Chọn Tỉnh / Thành phố --</option>
                                                {provinces.map((p) => (
                                                    <option key={p.provinceId} value={p.provinceId}>{p.provinceName}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="checkout-select-group">
                                            <label className="checkout-sublabel">Quận / Huyện *</label>
                                            <select
                                                className="checkout-select"
                                                value={tempAddress.districtId}
                                                onChange={handleTempDistrictChange}
                                                disabled={!tempAddress.provinceId || isLoadingTempDistricts}
                                            >
                                                <option value="">{isLoadingTempDistricts ? 'Đang tải...' : '-- Chọn Quận / Huyện --'}</option>
                                                {tempDistricts.map((d) => (
                                                    <option key={d.districtId} value={d.districtId}>{d.districtName}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="checkout-select-group">
                                            <label className="checkout-sublabel">Phường / Xã *</label>
                                            <select
                                                className="checkout-select"
                                                value={tempAddress.wardCode}
                                                onChange={(e) => setTempAddress((prev) => ({ ...prev, wardCode: e.target.value }))}
                                                disabled={!tempAddress.districtId || isLoadingTempWards}
                                            >
                                                <option value="">{isLoadingTempWards ? 'Đang tải...' : '-- Chọn Phường / Xã --'}</option>
                                                {tempWards.map((w) => (
                                                    <option key={w.wardCode} value={w.wardCode}>{w.wardName}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="checkout-street-group">
                                        <label className="checkout-sublabel">Số nhà, ngõ/ngách, tên đường cụ thể *</label>
                                        <input
                                            type="text"
                                            className="checkout-input"
                                            value={tempAddress.streetAddress}
                                            maxLength={150}
                                            placeholder="Ví dụ: 77 Đ. Tân Lập 2 hoặc 1 Võ Văn Ngân"
                                            onChange={(e) => setTempAddress((prev) => ({ ...prev, streetAddress: e.target.value }))}
                                        />
                                    </div>

                                    {tempPreviewAddress && (
                                        <div className="checkout-address-preview">
                                            <span className="checkout-address-preview-label"><MaterialCommunityIcon name="map-marker" size={15} /> Địa chỉ hoàn chỉnh xem trước:</span>
                                            <span className="checkout-address-preview-text">{tempPreviewAddress}</span>
                                        </div>
                                    )}

                                    <label className="checkout-save-default-checkbox">
                                        <input
                                            type="checkbox"
                                            checked={tempAddress.isDefault}
                                            onChange={(e) => setTempAddress((prev) => ({ ...prev, isDefault: e.target.checked }))}
                                        />
                                        <span>Đặt làm địa chỉ giao hàng mặc định cho các đơn hàng sau</span>
                                    </label>

                                    {activeAddress && (
                                        <button
                                            type="button"
                                            className="checkout-revert-address-btn"
                                            onClick={() => setAddressEditMode(false)}
                                        >
                                            ← Quay lại địa chỉ hiện tại
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="checkout-address-modal-footer">
                            <button
                                type="button"
                                className="checkout-modal-btn-secondary"
                                onClick={() => setIsAddressModalOpen(false)}
                            >
                                Hủy
                            </button>
                            <button
                                type="button"
                                className="checkout-modal-btn-primary"
                                onClick={handleConfirmAddressModal}
                            >
                                Xác nhận & Cập nhật
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {successOrder && (
                <div className="checkout-modal-overlay">
                    <div className="checkout-modal-content">
                        <div className="checkout-success-icon"><MaterialCommunityIcon name="check-circle-outline" size={42} /></div>
                        <h2 className="checkout-success-title">Đặt hàng thành công!</h2>
                        <p className="checkout-success-desc">
                            Cảm ơn bạn đã lựa chọn SERN Bookstore. Đơn hàng của bạn đã được ghi nhận vào hệ thống và đang được chuẩn bị để đóng gói chuyển giao.
                        </p>

                        <div className="checkout-success-details">
                            <div className="checkout-success-row checkout-success-reference">
                                <span className="checkout-success-label">Mã tham chiếu đơn:</span>
                                <span className="checkout-success-value">
                                    <span className="checkout-success-code">{successOrder.orderCode}</span>
                                    <button
                                        type="button"
                                        className="order-copy-id-btn"
                                        title="Sao chép toàn bộ mã đơn"
                                        onClick={() => {
                                            if (navigator?.clipboard?.writeText) {
                                                navigator.clipboard.writeText(successOrder.orderCode).catch(() => triggerToast('Không thể sao chép mã đơn hàng.', 'warning'));
                                            }
                                        }}
                                    >
                                        <MaterialCommunityIcon name="content-copy" size={15} />
                                        Chép mã
                                    </button>
                                </span>
                            </div>
                            <div className="checkout-success-row checkout-success-recipient">
                                <span className="checkout-success-label">Người nhận hàng:</span>
                                <span className="checkout-success-value">{successOrder.fullName}</span>
                            </div>
                            <div className="checkout-success-row checkout-success-recipient">
                                <span className="checkout-success-label">Số điện thoại:</span>
                                <span className="checkout-success-value">{successOrder.phone}</span>
                            </div>
                            <div className="checkout-success-row checkout-success-address">
                                <span className="checkout-success-label">Địa chỉ giao:</span>
                                <span className="checkout-success-value">{successOrder.address}</span>
                            </div>
                            {successOrder.ghnCode && (
                                <div className="checkout-success-row checkout-success-shipping-code">
                                    <span className="checkout-success-label">Mã vận đơn GHN:</span>
                                    <span className="checkout-success-value" style={{ color: '#c2410c', fontWeight: 700 }}>
                                        {successOrder.ghnCode}
                                    </span>
                                </div>
                            )}
                            <div className="checkout-success-row checkout-success-payment">
                                <span className="checkout-success-label">Phương thức:</span>
                                <span className="checkout-success-value">{successOrder.paymentMethod}</span>
                            </div>
                            <div className="checkout-success-row checkout-success-total">
                                <span className="checkout-success-label">Tổng thanh toán:</span>
                                <span className="checkout-success-value">{formatCurrency(successOrder.total)}</span>
                            </div>
                        </div>

                        <div className="checkout-modal-actions">
                            {onViewOrders && (
                                <button
                                    type="button"
                                    className="checkout-modal-btn-primary"
                                    onClick={onViewOrders}
                                >
                                    Xem đơn hàng của tôi
                                </button>
                            )}
                            <button
                                type="button"
                                className={onViewOrders ? "checkout-modal-btn-secondary" : "checkout-modal-btn-primary"}
                                onClick={onContinueShopping}
                            >
                                Tiếp tục mua sắm
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default CheckoutPage;
