import { useMemo, useState } from 'react';
import shippingService from '../services/shippingService';
import {
    composeFullAddress,
    getSavedShippingLocation,
    resolveAddressToGhn,
    setSavedShippingLocation
} from '../utils/addressHelper';
import { MapPinIcon, TruckIcon } from './common/Icons';

function getUserName(user) {
    return user?.fullName || user?.full_name || '';
}

function getUserPhone(user) {
    return user?.phone || user?.phoneNumber || user?.phone_number || '';
}

function getInitialLocation(user) {
    const saved = getSavedShippingLocation();
    if (saved) return saved;
    if (user?.address) {
        return {
            address: user.address,
            fullName: getUserName(user),
            phone: getUserPhone(user)
        };
    }
    return null;
}

function BookShippingInfo({ currentUser = null }) {
    const [locationOverride, setLocationOverride] = useState(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isCustomMode, setIsCustomMode] = useState(false);
    const [provinces, setProvinces] = useState([]);
    const [districts, setDistricts] = useState([]);
    const [wards, setWards] = useState([]);
    const [isLoadingProvinces, setIsLoadingProvinces] = useState(false);
    const [isLoadingDistricts, setIsLoadingDistricts] = useState(false);
    const [isLoadingWards, setIsLoadingWards] = useState(false);
    const [form, setForm] = useState({ provinceId: '', districtId: '', wardCode: '', streetAddress: '' });
    const [error, setError] = useState('');

    const location = locationOverride || getInitialLocation(currentUser);

    const selectedProvince = useMemo(() => provinces.find((item) => String(item.provinceId) === String(form.provinceId)), [provinces, form.provinceId]);
    const selectedDistrict = useMemo(() => districts.find((item) => String(item.districtId) === String(form.districtId)), [districts, form.districtId]);
    const selectedWard = useMemo(() => wards.find((item) => String(item.wardCode) === String(form.wardCode)), [wards, form.wardCode]);

    const loadDistricts = async (provinceId) => {
        if (!provinceId) {
            setDistricts([]);
            return;
        }
        setIsLoadingDistricts(true);
        try {
            const response = await shippingService.getDistricts(provinceId);
            setDistricts(Array.isArray(response?.data) ? response.data : []);
        } catch {
            setDistricts([]);
            setError('Không thể tải danh sách quận/huyện.');
        } finally {
            setIsLoadingDistricts(false);
        }
    };

    const loadWards = async (districtId) => {
        if (!districtId) {
            setWards([]);
            return;
        }
        setIsLoadingWards(true);
        try {
            const response = await shippingService.getWards(districtId);
            setWards(Array.isArray(response?.data) ? response.data : []);
        } catch {
            setWards([]);
            setError('Không thể tải danh sách phường/xã.');
        } finally {
            setIsLoadingWards(false);
        }
    };

    const openModal = async () => {
        setError('');
        setIsModalOpen(true);
        setIsCustomMode(false);
        setForm({
            provinceId: location?.provinceId ? String(location.provinceId) : '',
            districtId: location?.districtId ? String(location.districtId) : '',
            wardCode: location?.wardCode ? String(location.wardCode) : '',
            streetAddress: location?.streetAddress || ''
        });
        if (provinces.length > 0) return;

        setIsLoadingProvinces(true);
        try {
            const response = await shippingService.getProvinces();
            const provinceList = Array.isArray(response?.data) ? response.data : [];
            setProvinces(provinceList);
            if (!location?.provinceId && location?.address) {
                const resolved = await resolveAddressToGhn(location.address, provinceList, shippingService);
                if (resolved?.provinceId) {
                    const resolvedAddress = composeFullAddress(
                        resolved.streetAddress,
                        resolved.wardName,
                        resolved.districtName,
                        resolved.provinceName
                    );
                    const resolvedLocation = {
                        ...resolved,
                        address: resolved.fullAddress || resolvedAddress,
                        fullAddress: resolved.fullAddress || resolvedAddress,
                        fullName: getUserName(currentUser),
                        phone: getUserPhone(currentUser)
                    };
                    setForm({
                        provinceId: String(resolved.provinceId),
                        districtId: String(resolved.districtId || ''),
                        wardCode: String(resolved.wardCode || ''),
                        streetAddress: resolved.streetAddress || ''
                    });
                    setSavedShippingLocation(resolvedLocation);
                    setLocationOverride(resolvedLocation);
                    if (resolved.districtId) await loadDistricts(resolved.provinceId);
                    if (resolved.wardCode && resolved.districtId) await loadWards(resolved.districtId);
                }
            } else if (location?.provinceId) {
                await loadDistricts(location.provinceId);
                if (location.districtId) await loadWards(location.districtId);
            }
        } catch {
            setError('Không thể tải danh sách địa chỉ.');
        } finally {
            setIsLoadingProvinces(false);
        }
    };

    const handleProvinceChange = async (event) => {
        const provinceId = event.target.value;
        setForm((current) => ({ ...current, provinceId, districtId: '', wardCode: '' }));
        setWards([]);
        await loadDistricts(provinceId);
    };

    const handleDistrictChange = async (event) => {
        const districtId = event.target.value;
        setForm((current) => ({ ...current, districtId, wardCode: '' }));
        await loadWards(districtId);
    };

    const handleSave = () => {
        if (!form.provinceId || !form.districtId || !form.wardCode || !form.streetAddress.trim()) {
            setError('Vui lòng chọn đủ tỉnh/thành, quận/huyện, phường/xã và nhập địa chỉ cụ thể.');
            return;
        }
        const address = composeFullAddress(form.streetAddress, selectedWard?.wardName, selectedDistrict?.districtName, selectedProvince?.provinceName);
        const nextLocation = {
            provinceId: Number(form.provinceId),
            provinceName: selectedProvince?.provinceName || '',
            districtId: Number(form.districtId),
            districtName: selectedDistrict?.districtName || '',
            wardCode: String(form.wardCode),
            wardName: selectedWard?.wardName || '',
            streetAddress: form.streetAddress.trim(),
            address,
            fullAddress: address,
            fullName: getUserName(currentUser),
            phone: getUserPhone(currentUser)
        };
        setSavedShippingLocation(nextLocation);
        setLocationOverride(nextLocation);
        setIsModalOpen(false);
        setIsCustomMode(false);
    };

    return (
        <section className="detail-shipping-card" aria-label="Thông tin vận chuyển">
            <div className="detail-shipping-heading"><TruckIcon size={19} /><strong>Thông tin vận chuyển</strong></div>
            <div className="detail-shipping-address-row">
                <MapPinIcon size={17} />
                <span>Giao đến <strong>{location?.address || 'Chưa thiết lập địa chỉ giao hàng'}</strong></span>
                <button type="button" className="detail-shipping-change-btn" onClick={openModal}>{location?.address ? 'Thay đổi' : 'Chọn địa chỉ'}</button>
            </div>
            <div className="detail-shipping-note">Phí vận chuyển và thời gian giao dự kiến sẽ được tính chính xác tại giỏ hàng.</div>
            {isModalOpen ? (
                <div className="detail-shipping-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsModalOpen(false); }}>
                    <div className="detail-shipping-modal" role="dialog" aria-modal="true" aria-labelledby="detail-shipping-modal-title">
                        <div className="detail-shipping-modal-header"><h3 id="detail-shipping-modal-title">Chọn địa chỉ giao hàng</h3><button type="button" onClick={() => setIsModalOpen(false)} aria-label="Đóng">×</button></div>
                        <div className="detail-shipping-modal-body">
                            <button type="button" className={`detail-address-option${!isCustomMode && location?.address ? ' active' : ''}`} onClick={() => setIsCustomMode(false)} disabled={!location?.address}>
                                <span className="detail-address-radio" /><span><strong>Giao đến địa chỉ mặc định</strong><small>{location?.address || 'Bạn chưa có địa chỉ mặc định'}</small></span>
                            </button>
                            <button type="button" className={`detail-address-option${isCustomMode ? ' active' : ''}`} onClick={() => setIsCustomMode(true)}>
                                <span className="detail-address-radio" /><span><strong>Giao đến địa chỉ khác</strong><small>Chọn tỉnh/thành, quận/huyện và phường/xã</small></span>
                            </button>
                            {isCustomMode ? (
                                <div className="detail-shipping-form">
                                    <label>Địa chỉ cụ thể<input value={form.streetAddress} onChange={(event) => setForm((current) => ({ ...current, streetAddress: event.target.value }))} placeholder="Số nhà, tên đường" /></label>
                                    <label>Tỉnh/Thành phố<select value={form.provinceId} onChange={handleProvinceChange} disabled={isLoadingProvinces}><option value="">Chọn tỉnh/thành phố</option>{provinces.map((item) => <option key={item.provinceId} value={item.provinceId}>{item.provinceName}</option>)}</select></label>
                                    <label>Quận/Huyện<select value={form.districtId} onChange={handleDistrictChange} disabled={!form.provinceId || isLoadingDistricts}><option value="">Chọn quận/huyện</option>{districts.map((item) => <option key={item.districtId} value={item.districtId}>{item.districtName}</option>)}</select></label>
                                    <label>Phường/Xã<select value={form.wardCode} onChange={(event) => setForm((current) => ({ ...current, wardCode: event.target.value }))} disabled={!form.districtId || isLoadingWards}><option value="">Chọn phường/xã</option>{wards.map((item) => <option key={item.wardCode} value={item.wardCode}>{item.wardName}</option>)}</select></label>
                                </div>
                            ) : null}
                            {error ? <div className="detail-shipping-error" role="alert">{error}</div> : null}
                        </div>
                        <div className="detail-shipping-modal-footer"><button type="button" className="detail-shipping-cancel-btn" onClick={() => setIsModalOpen(false)}>Hủy</button><button type="button" className="detail-shipping-confirm-btn" onClick={isCustomMode ? handleSave : () => setIsModalOpen(false)} disabled={!location?.address && !isCustomMode}>Xác nhận</button></div>
                    </div>
                </div>
            ) : null}
        </section>
    );
}

export default BookShippingInfo;
