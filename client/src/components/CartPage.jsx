import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
    fetchCart,
    updateCartItem,
    removeFromCart,
    clearCart,
    validateCart
} from '../store/slices/cartSlice';
import CartTable from './CartTable';
import bookService from '../services/bookService';
import CartSummary from './CartSummary';
import EmptyCart from './EmptyCart';
import { MaterialCommunityIcon } from './common/Icons';
import { useShippingRule, calculateSelectedItemsTotals } from '../utils/pricing';
import './Cart.css';

function cleanCartData(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const result = [];

    for (const it of rawList) {
        if (!it || typeof it !== 'object') continue;
        const id = it.bookId || it.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const rawStock = Number(
            it.stockQuantity ??
            it.stock ??
            it.quantityInStock ??
            it.quantity ??
            0
        );
        const stock = Math.max(0, Number.isFinite(rawStock) ? rawStock : 0);
        const isDeleted = Boolean(it.isDeleted || it.book_is_deleted || it.isDelete);
        const safeQuantity = stock > 0 && !isDeleted
            ? Math.max(1, Math.min(stock, Number(it.quantity) || 1))
            : 0;

        result.push({
            ...it,
            id,
            bookId: id,
            title: String(it.title || 'Ấn phẩm sách'),
            author: it.author ? String(it.author) : '',
            price: Math.max(0, Number(it.price) || 0),
            discount: Math.max(0, Math.min(100, Number(it.discount) || 0)),
            quantity: safeQuantity,
            stock,
            stockQuantity: stock,
            isDeleted
        });
    }

    return result;
}

function CartPage({
    cart = null,
    onContinueShopping,
    onCheckout,
    onUpdateQuantityOverride,
    onRemoveItemOverride,
    onClearCartOverride
}) {
    const dispatch = useDispatch();
    const reduxCart = useSelector((state) => state.cart);
    const isAuthenticated = Boolean(sessionStorage.getItem('accessToken'));

    const [localGuestItems, setLocalGuestItems] = useState(() => {
        if (cart && Array.isArray(cart.items)) return cleanCartData(cart.items);
        try {
            const saved = localStorage.getItem('guestCart');
            if (saved) {
                const parsed = JSON.parse(saved);
                return cleanCartData(parsed);
            }
        } catch {
            return [];
        }
        return [];
    });

    const items = useMemo(() => {
        if (isAuthenticated && Array.isArray(reduxCart.items)) {
            return cleanCartData(reduxCart.items);
        }
        return localGuestItems;
    }, [isAuthenticated, reduxCart.items, localGuestItems]);
    const [guestPricing, setGuestPricing] = useState({})
    const guestBookIdsKey = !isAuthenticated ? items.map((item) => item.bookId || item.id).sort().join(',') : ''
    const guestItemsRef = useRef(items)
    useEffect(() => {
        guestItemsRef.current = items
    }, [items])

    const refreshGuestPricing = useCallback(async () => {
        if (isAuthenticated || guestItemsRef.current.length === 0 || document.visibilityState !== 'visible') return
        const sourceItems = guestItemsRef.current
        const results = await Promise.all(sourceItems.map(async (item) => {
            try {
                return await bookService.getById(item.bookId || item.id)
            } catch {
                return null
            }
        }))
        const nextPricing = Object.fromEntries(results.filter(Boolean).map((book) => [book.id, book]))
        setGuestPricing((current) => ({ ...current, ...nextPricing }))
        const refreshed = guestItemsRef.current.map((item) => {
            const book = nextPricing[item.bookId || item.id]
            if (!book) return item
            return {
                ...item,
                price: book.price,
                discount: book.discount,
                effectiveDiscount: book.effectiveDiscount,
                flashSaleDiscount: book.flash_sale_discount,
                flashSaleActive: book.flashSaleActive,
                unitPrice: book.effectivePrice,
                flashSaleEndsAt: book.flash_sale_ends_at,
                stock: Number(book.quantity) || item.stock,
                stockQuantity: Number(book.quantity) || item.stockQuantity,
            }
        })
        guestItemsRef.current = refreshed
        setLocalGuestItems(refreshed)
        try {
            localStorage.setItem('guestCart', JSON.stringify(refreshed))
        } catch {
            return
        }
    }, [isAuthenticated])

    useEffect(() => {
        if (isAuthenticated || items.length === 0) return undefined
        const initial = setTimeout(refreshGuestPricing, 0)
        const interval = window.setInterval(refreshGuestPricing, 15000)
        document.addEventListener('visibilitychange', refreshGuestPricing)
        return () => {
            clearTimeout(initial)
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refreshGuestPricing)
        }
    }, [isAuthenticated, guestBookIdsKey, refreshGuestPricing, items.length])

    const displayedItems = useMemo(() => isAuthenticated ? items : items.map((item) => {
        const book = guestPricing[item.bookId || item.id]
        if (!book) return item
        return {
            ...item,
            price: book.price,
            discount: book.discount,
            effectiveDiscount: book.effectiveDiscount,
            flashSaleDiscount: book.flash_sale_discount,
            flashSaleActive: book.flashSaleActive,
            unitPrice: book.effectivePrice,
            flashSaleEndsAt: book.flash_sale_ends_at,
            stock: Number(book.quantity) || item.stock,
            stockQuantity: Number(book.quantity) || item.stockQuantity,
        }
    }), [isAuthenticated, items, guestPricing])

    useEffect(() => {
        if (isAuthenticated && reduxCart.fetchStatus === 'idle') {
            dispatch(fetchCart());
        }
    }, [isAuthenticated, reduxCart.fetchStatus, dispatch]);

    useEffect(() => {
        if (!isAuthenticated) return undefined
        const refreshAuthenticatedCart = () => {
            if (document.visibilityState === 'visible' && reduxCart.fetchStatus !== 'loading') {
                dispatch(fetchCart())
            }
        }
        const interval = window.setInterval(refreshAuthenticatedCart, 15000)
        document.addEventListener('visibilitychange', refreshAuthenticatedCart)
        return () => {
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refreshAuthenticatedCart)
        }
    }, [isAuthenticated, reduxCart.fetchStatus, dispatch]);

    const [selectedItemIds, setSelectedItemIds] = useState(() => {
        return items
            .filter((it) => it.stock > 0)
            .map((it) => it.bookId || it.id);
    });

    const [toast, setToast] = useState(null);
    const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
    const toastTimerRef = useRef(null);

    useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    }, []);

    const triggerToast = useCallback((message, type = 'success') => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ message, type });
        toastTimerRef.current = setTimeout(() => {
            setToast(null);
            toastTimerRef.current = null;
        }, 3000);
    }, []);

    useEffect(() => {
        const handleStorage = (e) => {
            if (e.key === 'guestCart') {
                try {
                    const next = JSON.parse(e.newValue || '[]');
                    setLocalGuestItems(cleanCartData(next));
                } catch {
                    setLocalGuestItems([]);
                }
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, []);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && showClearConfirmModal) {
                setShowClearConfirmModal(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showClearConfirmModal]);

    const handleToggleSelect = (itemId) => {
        const item = items.find((it) => (it.bookId || it.id) === itemId);
        if (item && (item.stock <= 0 || item.isDeleted)) {
            triggerToast(item.isDeleted ? 'Sản phẩm này đã ngừng kinh doanh, không thể chọn mua.' : 'Sản phẩm này tạm thời hết hàng, không thể chọn mua.', 'warning');
            return;
        }

        setSelectedItemIds((prev) =>
            prev.includes(itemId)
                ? prev.filter((id) => id !== itemId)
                : [...prev, itemId]
        );
    };

    const handleToggleSelectAll = () => {
        const availableItemIds = items
            .filter((it) => it.stock > 0)
            .map((it) => it.bookId || it.id);

        if (availableItemIds.length === 0) {
            triggerToast('Không có sản phẩm nào còn hàng để chọn.', 'warning');
            return;
        }

        const isAllAvailableSelected = availableItemIds.every((id) => selectedItemIds.includes(id));
        if (isAllAvailableSelected) {
            setSelectedItemIds([]);
        } else {
            setSelectedItemIds(availableItemIds);
        }
    };

    const handleUpdateQuantity = (bookId, nextQuantity) => {
        if (onUpdateQuantityOverride) {
            onUpdateQuantityOverride(bookId, nextQuantity);
            return;
        }

        if (isAuthenticated) {
            dispatch(updateCartItem({ bookId, quantity: nextQuantity }))
                .unwrap()
                .then(() => {
                    triggerToast('Đã cập nhật số lượng cuốn sách.', 'success');
                })
                .catch((err) => {
                    triggerToast(err || 'Không thể cập nhật số lượng.', 'warning');
                });
            return;
        }

        setLocalGuestItems((prev) => {
            const next = prev.map((item) => {
                const id = item.bookId || item.id;
                if (id === bookId) {
                    const safeQuantity = item.stock > 0
                        ? Math.max(1, Math.min(item.stock, nextQuantity))
                        : 0;
                    return { ...item, quantity: safeQuantity };
                }
                return item;
            });
            try {
            localStorage.setItem('guestCart', JSON.stringify(next));
            window.dispatchEvent(new CustomEvent('sern:guest-cart-updated'));
            } catch {
                return next;
            }
            return next;
        });

        triggerToast('Đã cập nhật số lượng cuốn sách.', 'success');
    };

    const handleRemoveItem = (bookId) => {
        if (onRemoveItemOverride) {
            onRemoveItemOverride(bookId);
            return;
        }

        if (isAuthenticated) {
            dispatch(removeFromCart(bookId))
                .unwrap()
                .then(() => {
                    setSelectedItemIds((prev) => prev.filter((id) => id !== bookId));
                    triggerToast('Đã xóa cuốn sách khỏi giỏ hàng.', 'info');
                })
                .catch((err) => {
                    triggerToast(err || 'Không thể xóa sản phẩm.', 'warning');
                });
            return;
        }

        setLocalGuestItems((prev) => {
            const next = prev.filter((item) => (item.bookId || item.id) !== bookId);
            try {
            localStorage.setItem('guestCart', JSON.stringify(next));
            window.dispatchEvent(new CustomEvent('sern:guest-cart-updated'));
            } catch {
                return next;
            }
            return next;
        });
        setSelectedItemIds((prev) => prev.filter((id) => id !== bookId));
        triggerToast('Đã xóa cuốn sách khỏi giỏ hàng.', 'info');
    };

    const requestClearCart = () => {
        if (items.length === 0) return;
        setShowClearConfirmModal(true);
    };

    const confirmClearCart = () => {
        if (onClearCartOverride) {
            onClearCartOverride();
        } else if (isAuthenticated) {
            dispatch(clearCart())
                .unwrap()
                .then(() => {
                    setLocalGuestItems([]);
                    setSelectedItemIds([]);
                })
                .catch((err) => {
                    triggerToast(err || 'Không thể làm trống giỏ hàng.', 'warning');
                });
        } else {
            setLocalGuestItems([]);
            setSelectedItemIds([]);
            try {
            localStorage.removeItem('guestCart');
            window.dispatchEvent(new CustomEvent('sern:guest-cart-updated'));
            } catch {
                return;
            }
        }
        setShowClearConfirmModal(false);
        triggerToast('Đã làm trống toàn bộ giỏ hàng.', 'info');
    };

    const selectedItems = useMemo(() => {
        return displayedItems.filter((item) => {
            const id = item.bookId || item.id;
            return item.stock > 0 && selectedItemIds.includes(id);
        });
    }, [displayedItems, selectedItemIds]);

    const shippingRule = useShippingRule();

    const handleCheckoutAction = async () => {
        if (selectedItems.length === 0) {
            triggerToast('Vui lòng tích chọn ít nhất 1 cuốn sách còn hàng để đặt hàng.', 'warning');
            return;
        }
        if (!isAuthenticated) {
            triggerToast('Vui lòng đăng nhập để tiến hành đặt hàng.', 'warning');
            return;
        }
        try {
            const result = await dispatch(validateCart()).unwrap();
            if (result && (result.isValid === false || (result.summary && result.summary.hasErrors))) {
                await dispatch(fetchCart());
                triggerToast(result.message || 'Giá hoặc tồn kho đã thay đổi. Giỏ hàng đã được cập nhật, vui lòng kiểm tra lại.', 'warning');
                return;
            }
            const refreshedCart = await dispatch(fetchCart()).unwrap();
            const refreshedItems = cleanCartData(refreshedCart?.items || [])
                .filter((item) => item.stock > 0 && selectedItemIds.includes(item.bookId || item.id));
            const refreshedTotals = calculateSelectedItemsTotals(refreshedItems);
            const refreshedShippingFee = refreshedTotals.subtotal >= shippingRule.freeThreshold
                ? 0
                : null;
            if (onCheckout) onCheckout(refreshedItems, refreshedTotals.subtotal + (refreshedShippingFee || 0));
        } catch (error) {
            triggerToast(error || 'Không thể xác thực giỏ hàng.', 'warning');
        }
    };

    const { selectedCount, subtotal } = useMemo(
        () => calculateSelectedItemsTotals(selectedItems),
        [selectedItems]
    );

    const shippingFee = subtotal >= shippingRule.freeThreshold ? 0 : null;
    const total = subtotal + (shippingFee || 0);


    return (
        <div className="cart-page-wrapper">
            <div className="cart-container">
                <div className="cart-header-section">
                    <h1 className="cart-page-title">
                        Giỏ hàng mua sắm
                        {items.length > 0 && <span className="cart-items-counter">({items.length} đầu sách)</span>}
                    </h1>
                </div>

                {toast && (
                    <div className="cart-toast-container">
                        <div className={`cart-toast ${toast.type}`}>
                            <span className="cart-toast-icon">
                                {toast.type === 'success' ? '✓' : toast.type === 'warning' ? '⚠' : 'ℹ'}
                            </span>
                            <span className="cart-toast-message">{toast.message}</span>
                        </div>
                    </div>
                )}
                {isAuthenticated && reduxCart.syncWarning && (
                    <div className="cart-toast warning" role="alert">
                        <span className="cart-toast-icon">?</span>
                        <span className="cart-toast-message">{reduxCart.syncWarning}</span>
                    </div>
                )}

                {items.length === 0 ? (
                    <EmptyCart onExploreBooks={onContinueShopping} />
                ) : (
                    <div className="cart-content-layout">
                        <div className="cart-main-column">
                            <CartTable
                                items={displayedItems}
                                selectedItemIds={selectedItemIds}
                                onToggleSelectAll={handleToggleSelectAll}
                                onToggleSelect={handleToggleSelect}
                                onUpdateQuantity={handleUpdateQuantity}
                                onRemoveItem={handleRemoveItem}
                                onClearCart={requestClearCart}
                            />
                        </div>

                        <div className="cart-sidebar-column">
                            <CartSummary
                                selectedCount={selectedCount}
                                subtotal={subtotal}
                                shippingFee={shippingFee}
                                total={total}
                                onCheckout={handleCheckoutAction}
                                onContinueShopping={onContinueShopping}
                            />
                        </div>
                    </div>
                )}

                {showClearConfirmModal && (
                    <div className="cart-modal-backdrop" onClick={() => setShowClearConfirmModal(false)}>
                        <div className="cart-modal-card" onClick={(e) => e.stopPropagation()}>
                            <div className="cart-modal-icon-wrap">
                                <span className="cart-modal-icon"><MaterialCommunityIcon name="delete" size={28} /></span>
                            </div>
                            <h3 className="cart-modal-title">Xác nhận làm trống giỏ hàng</h3>
                            <p className="cart-modal-desc">
                                Bạn có chắc chắn muốn xóa toàn bộ {items.length} sản phẩm khỏi giỏ hàng? Thao tác này không thể hoàn tác.
                            </p>
                            <div className="cart-modal-actions">
                                <button
                                    type="button"
                                    className="cart-modal-btn cancel"
                                    onClick={() => setShowClearConfirmModal(false)}
                                >
                                    Giữ lại sách
                                </button>
                                <button
                                    type="button"
                                    className="cart-modal-btn confirm"
                                    onClick={confirmClearCart}
                                >
                                    Đồng ý xóa hết
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

export default CartPage;
