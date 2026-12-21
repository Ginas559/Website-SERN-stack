
import { useState, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import BookCard from "./BookCard";
import BookReviews from "./BookReviews";
import { addToCart } from "../store/slices/cartSlice";
import { addToWishlist, removeFromWishlist } from "../store/slices/wishlistSlice";
import { BookIcon, HeartIcon, MaterialCommunityIcon } from './common/Icons';
import { formatCurrency } from '../utils/formatters';
import IsbnBarcode from './IsbnBarcode';
import BookShippingInfo from './BookShippingInfo';

function BookDetail({
    book,
    onBack,
    onSelectBook,
    onAddToCart,
    onBuyNow,
    currentUser,
    canShop = true,
    onRequireLogin,
    initialReviewTab = 'reviews',
    scrollToReviews = false,
    scrollToOwnReview = false
}) {
    const dispatch = useDispatch();
    const reduxWishlist = useSelector((state) => state.wishlist);
    const isAuthenticated = Boolean(localStorage.getItem('accessToken'));

    const [quantity, setQuantity] = useState(1);
    const [addedNotice, setAddedNotice] = useState(null);
    const [isAdding, setIsAdding] = useState(false);
    const addInFlightRef = useRef(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [isBuyingNow, setIsBuyingNow] = useState(false);
    const [buyNowError, setBuyNowError] = useState('');
    const [optimisticFavorite, setOptimisticFavorite] = useState(null);
    const [relatedPage, setRelatedPage] = useState(1);
    const addedNoticeTimerRef = useRef(null);

    const relatedBooks = Array.isArray(book?.relatedBooks) ? book.relatedBooks : [];
    const relatedPageSize = 4;
    const relatedTotalPages = relatedBooks.length > relatedPageSize
        ? Math.ceil(relatedBooks.length / relatedPageSize)
        : 1;
    const visibleRelatedBooks = relatedBooks.slice(
        (relatedPage - 1) * relatedPageSize,
        relatedPage * relatedPageSize
    );

    useEffect(() => () => {
        if (addedNoticeTimerRef.current) clearTimeout(addedNoticeTimerRef.current);
    }, []);

    useEffect(() => {
        if (!book?.flash_sale_ends_at) return undefined;
        const initialTimer = setTimeout(() => setCurrentTime(Date.now()), 0);
        const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
        return () => {
            clearTimeout(initialTimer);
            clearInterval(timer);
        };
    }, [book?.flash_sale_ends_at]);

    const isFavoriteRedux = isAuthenticated && Array.isArray(reduxWishlist.items)
        ? reduxWishlist.items.some((it) => (it.bookId || it.id) === book.id)
        : null;

    const [isFavoriteLocal, setIsFavoriteLocal] = useState(() => {
        try {
            const current = JSON.parse(localStorage.getItem('guestWishlist') || '[]');
            return current.some((it) => (it.bookId || it.id) === book.id);
        } catch {
            return false;
        }
    });

    const isFavorite = optimisticFavorite !== null
        ? optimisticFavorite
        : (isFavoriteRedux !== null ? isFavoriteRedux : isFavoriteLocal);

    useEffect(() => {
        const searchParams = new URLSearchParams(window.location.search);
        const hasDiscussionTab = searchParams.get('tab') === 'discussion';
        const hasReviewFocus = searchParams.get('focus') === 'review';
        const hasReviewHash = window.location.hash === '#book-reviews-section';

        let timer = null;
        const frame = requestAnimationFrame(() => {
            if (!(hasDiscussionTab || hasReviewFocus || hasReviewHash || scrollToReviews)) {
                window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
                return;
            }

            timer = setTimeout(() => {
                const section = document.getElementById('book-reviews-section');
                if (section) {
                    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }, 180);

        });

        return () => {
            cancelAnimationFrame(frame);
            if (timer) clearTimeout(timer);
        };
    }, [book?.id, scrollToReviews]);

    if (!book) return null;

    const discount = Number(book.discount) || 0;
    const originalPrice = Number(book.price) || 0;
    const saleStartsAt = book.flash_sale_starts_at ? new Date(book.flash_sale_starts_at).getTime() : Infinity;
    const saleEndsAt = book.flash_sale_ends_at ? new Date(book.flash_sale_ends_at).getTime() : -Infinity;
    const flashSaleActive = book.flashSaleActive && currentTime >= saleStartsAt && currentTime < saleEndsAt;
    const saleSecondsLeft = flashSaleActive ? Math.max(0, Math.ceil((saleEndsAt - currentTime) / 1000)) : 0;
    const saleCountdown = `${String(Math.floor(saleSecondsLeft / 3600)).padStart(2, '0')}:${String(Math.floor((saleSecondsLeft % 3600) / 60)).padStart(2, '0')}:${String(saleSecondsLeft % 60).padStart(2, '0')}`;
    const effectiveDiscount = flashSaleActive ? Number(book.flash_sale_discount) || 0 : (Number(book.discount) || 0);
    const finalPrice = Math.round(originalPrice * (100 - effectiveDiscount) / 100);

    const pubDate = book.publication_date
        ? new Date(book.publication_date).toLocaleDateString("vi-VN")
        : null;

    const stockCount = Number(book.quantity) || 0;
    const inStock = stockCount > 0;
    const branchStocks = Array.isArray(book.branchStocks) ? book.branchStocks : [];

    const handleAdd = async () => {
        if (!inStock || addInFlightRef.current) return;
        const quantityToAdd = quantity;
        addInFlightRef.current = true;
        setIsAdding(true);
        try {
            if (onAddToCart) {
                await onAddToCart(book, quantityToAdd);
            } else if (isAuthenticated) {
                const result = await dispatch(addToCart({ bookId: book.id, quantity: quantityToAdd }));
                if (addToCart.rejected.match(result)) throw new Error(result.payload || 'Không thể thêm vào giỏ hàng.');
            } else {
                try {
                const current = JSON.parse(localStorage.getItem("guestCart") || "[]");
                const existingIndex = current.findIndex((item) => (item.bookId || item.id) === book.id);
                if (existingIndex >= 0) {
                    current[existingIndex].quantity = Math.min(stockCount, current[existingIndex].quantity + quantityToAdd);
                } else {
                    current.unshift({
                        id: book.id,
                        bookId: book.id,
                        title: book.title,
                        author: book.author,
                        price: originalPrice,
                        discount,
                        effectiveDiscount,
                        flashSaleDiscount: book.flash_sale_discount,
                        flashSaleActive,
                        flashSaleEndsAt: book.flash_sale_ends_at,
                        unitPrice: finalPrice,
                        quantity: quantityToAdd,
                        stock: stockCount,
                        image: book.image
                    });
                }
                localStorage.setItem("guestCart", JSON.stringify(current));
                window.dispatchEvent(new CustomEvent('sern:guest-cart-updated'));
                } catch {
                    return;
                }
            }
            setAddedNotice(quantityToAdd);
            if (addedNoticeTimerRef.current) clearTimeout(addedNoticeTimerRef.current);
            addedNoticeTimerRef.current = setTimeout(() => {
                setAddedNotice(null);
                addedNoticeTimerRef.current = null;
            }, 2500);
        } finally {
            addInFlightRef.current = false;
            setIsAdding(false);
        }
    };

    const handleToggleFavorite = () => {
        const nextState = !isFavorite;
        setOptimisticFavorite(nextState);
        setIsFavoriteLocal(nextState);

        if (isAuthenticated) {
            if (nextState) {
                dispatch(addToWishlist(book.id));
            } else {
                dispatch(removeFromWishlist(book.id));
            }
            return;
        }

        try {
            const current = JSON.parse(localStorage.getItem('guestWishlist') || '[]');
            if (nextState) {
                if (!current.some((it) => (it.bookId || it.id) === book.id)) {
                    current.unshift({
                        id: book.id,
                        bookId: book.id,
                        title: book.title,
                        author: book.author,
                        price: originalPrice,
                        discount,
                        stock: stockCount,
                        image: book.image
                    });
                }
            } else {
                const filtered = current.filter((it) => (it.bookId || it.id) !== book.id);
                localStorage.setItem('guestWishlist', JSON.stringify(filtered));
                return;
            }
            localStorage.setItem('guestWishlist', JSON.stringify(current));
        } catch {
            return;
        }
    };

    const handleBuyNow = async () => {
        if (!inStock || !onBuyNow || isBuyingNow) return;
        setBuyNowError('');
        setIsBuyingNow(true);
        try {
            await onBuyNow(book, quantity);
        } catch (error) {
            setBuyNowError(typeof error === 'string' ? error : (error?.message || 'Không thể thêm sản phẩm vào giỏ hàng.'));
        } finally {
            setIsBuyingNow(false);
        }
    };

    return (
        <div className="books-container detail-page">
            <button type="button" className="detail-back-btn" onClick={onBack}>
                <span aria-hidden="true">←</span> Quay lại danh sách sách
            </button>

            <div className="detail-breadcrumb">Nhà sách <span aria-hidden="true">/</span> Chi tiết sản phẩm</div>

            <div className="book-detail-card">
                <div className="detail-left-column">
                    <section className="detail-gallery" aria-label="Ảnh bìa sách">
                    <div className="detail-cover-wrap">
                        {book.image ? (
                            <img
                                src={book.image}
                                alt={book.title}
                                className="detail-cover"
                                onError={(e) => {
                                    e.target.style.display = "none";
                                    if (e.target.nextSibling) e.target.nextSibling.style.display = "flex";
                                }}
                            />
                        ) : null}
                        <div
                            className="book-cover-placeholder detail-cover-placeholder"
                            style={{ display: book.image ? "none" : "flex" }}
                        >
                            <BookIcon size={64} />
                        </div>
                        {flashSaleActive ? <span className="discount-badge">Flash Sale -{effectiveDiscount}%</span> : (effectiveDiscount > 0 ? <span className="discount-badge">-{effectiveDiscount}%</span> : null)}
                    </div>
                    <div className="detail-gallery-caption">
                        <span className="detail-gallery-caption-icon" aria-hidden="true">▣</span>
                        Hình ảnh sản phẩm có thể thay đổi theo từng đợt phát hành
                    </div>

                    {canShop ? (
                    <div className="detail-gallery-buy-panel">
                        <div className="detail-buy-heading">
                            <span>Số lượng</span>
                        </div>
                        {inStock ? (
                            <>
                                <div className="detail-buy-controls">
                                    <div className="detail-quantity-control" aria-label="Chọn số lượng">
                                        <button
                                            type="button"
                                            disabled={quantity <= 1}
                                            onClick={() => setQuantity(Math.max(1, quantity - 1))}
                                            aria-label="Giảm số lượng"
                                        >
                                            −
                                        </button>
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            aria-label="Số lượng sản phẩm"
                                            value={quantity}
                                            min="1"
                                            max={stockCount}
                                            onKeyDown={(e) => { if (['e', 'E', '+', '-', '.', ','].includes(e.key)) e.preventDefault(); }}
                                            onChange={(e) => setQuantity(Math.max(1, Math.min(stockCount, parseInt(e.target.value, 10) || 1)))}
                                        />
                                        <button
                                            type="button"
                                            disabled={quantity >= stockCount}
                                            onClick={() => setQuantity(Math.min(stockCount, quantity + 1))}
                                            aria-label="Tăng số lượng"
                                        >
                                            +
                                        </button>
                                    </div>
                                    <button type="button" className="detail-cart-btn" onClick={handleAdd} disabled={isAdding}>
                                        {isAdding ? 'Đang thêm...' : null}
                                        <MaterialCommunityIcon name="cart" size={18} />
                                        Thêm vào giỏ hàng
                                    </button>
                                </div>
                                <div className="detail-secondary-actions">
                                    <button
                                        type="button"
                                        className={`detail-favorite-btn${isFavorite ? " is-favorite" : ""}`}
                                        onClick={handleToggleFavorite}
                                        title={isFavorite ? "Bỏ thích" : "Thêm vào yêu thích"}
                                    >
                                        <HeartIcon size={18} />
                                        <span>{isFavorite ? "Đã thêm vào yêu thích" : "Thêm vào yêu thích"}</span>
                                    </button>
                                    <button type="button" className="detail-buy-now-btn" onClick={handleBuyNow} disabled={isBuyingNow}>
                                        {isBuyingNow ? 'Đang chuẩn bị giỏ hàng...' : 'Mua ngay'}
                                    </button>
                                </div>
                                {buyNowError ? (
                                    <p role="alert" style={{ color: '#b91c1c', margin: '8px 0 0' }}>{buyNowError}</p>
                                ) : null}
                            </>
                        ) : (
                            <div className="detail-out-stock-message">Sản phẩm hiện chưa có sẵn để đặt mua.</div>
                        )}
                    </div>
                    ) : null}

                    {addedNotice !== null ? (
                        <div className="detail-added-notice" role="status">
                            <span aria-hidden="true">✓</span> Đã thêm {addedNotice} cuốn vào giỏ hàng thành công!
                        </div>
                    ) : null}

                    <div className="detail-purchase-note detail-gallery-trust-note">
                        <span className="detail-purchase-note-icon" aria-hidden="true">✓</span>
                        <span>Sản phẩm chính hãng, thông tin xuất bản được hiển thị theo dữ liệu của ấn phẩm.</span>
                    </div>
                    </section>

                    <section className="detail-policy-card" aria-label="Cam kết và chính sách">
                        <h2 className="detail-policy-title">Cam kết &amp; chính sách</h2>
                        <div className="detail-policy-list">
                            <div className="detail-policy-item">
                                <MaterialCommunityIcon name="truck-delivery" size={18} />
                                <span><strong>Giao hàng rõ ràng</strong><small>Phí và thời gian giao được tính tại giỏ hàng.</small></span>
                                <MaterialCommunityIcon name="arrow-right" size={15} />
                            </div>
                            <div className="detail-policy-item">
                                <MaterialCommunityIcon name="sync" size={18} />
                                <span><strong>Hỗ trợ đổi trả</strong><small>Tiếp nhận hỗ trợ theo chính sách của nhà sách.</small></span>
                                <MaterialCommunityIcon name="arrow-right" size={15} />
                            </div>
                            <div className="detail-policy-item">
                                <MaterialCommunityIcon name="shield-check" size={18} />
                                <span><strong>Sách đúng thông tin</strong><small>Thông tin xuất bản được hiển thị theo ấn phẩm.</small></span>
                                <MaterialCommunityIcon name="arrow-right" size={15} />
                            </div>
                        </div>
                    </section>
                </div>

                <section className="detail-purchase" aria-label="Thông tin mua hàng">
                    <div className="detail-badge-group">
                        {inStock ? (
                            <span className="detail-badge-stock">Còn hàng</span>
                        ) : (
                            <span className="detail-badge-out">Tạm hết hàng</span>
                        )}
                        {Array.isArray(book.categories) ? book.categories.map((c) => (
                            <span key={c.id} className="detail-badge">{c.name}</span>
                        )) : null}
                    </div>

                    <h1 className="detail-title">{book.title}</h1>
                    <div className="detail-author">Tác giả: <strong>{book.author}</strong></div>

                    <div className="detail-price-box">
                        <div className="detail-price-line">
                            <span className="detail-price">{formatCurrency(finalPrice)}</span>
                            {flashSaleActive ? <span className="detail-discount-label">Flash Sale · giảm {effectiveDiscount}%</span> : (effectiveDiscount > 0 ? <span className="detail-discount-label">-{effectiveDiscount}%</span> : null)}
                        </div>
                        {effectiveDiscount > 0 ? <span className="detail-old-price">Giá trước giảm: {formatCurrency(originalPrice)}</span> : null}
                        {flashSaleActive && book.flash_sale_ends_at ? (
                            <span className="detail-sale-time" role="timer" aria-label={`Flash Sale còn ${saleCountdown}`}>
                                <span className="detail-sale-time-label">Kết thúc sau</span>
                                <time className="detail-sale-countdown">{saleCountdown}</time>
                            </span>
                        ) : null}
                    </div>

                    <BookShippingInfo currentUser={currentUser} />

                    <section className="detail-publication-info" aria-label="Thông tin xuất bản">
                        <div className="detail-section-heading">
                            <h2 className="detail-publication-title">Thông tin xuất bản</h2>
                        </div>
                        <div className="detail-publication-grid">
                            {book.isbn ? (
                                <div className="detail-publication-item">
                                    <span className="detail-publication-label">ISBN</span>
                                    <span className="detail-publication-value">{book.isbn}</span>
                                </div>
                            ) : null}
                            {book.publisher ? (
                                <div className="detail-publication-item">
                                    <span className="detail-publication-label">Nhà xuất bản</span>
                                    <span className="detail-publication-value">{book.publisher}</span>
                                </div>
                            ) : null}
                            {book.publication_year ? (
                                <div className="detail-publication-item">
                                    <span className="detail-publication-label">Năm xuất bản</span>
                                    <span className="detail-publication-value">{book.publication_year}</span>
                                </div>
                            ) : null}
                            {book.edition ? (
                                <div className="detail-publication-item">
                                    <span className="detail-publication-label">Ấn bản</span>
                                    <span className="detail-publication-value">{book.edition}</span>
                                </div>
                            ) : null}
                            {pubDate ? (
                                <div className="detail-publication-item">
                                    <span className="detail-publication-label">Ngày xuất bản</span>
                                    <span className="detail-publication-value">{pubDate}</span>
                                </div>
                            ) : null}
                        </div>
                         {book.isbn ? <IsbnBarcode isbn={book.isbn} showActions /> : null}
                    </section>
                </section>
            </div>

            <section className="detail-description-card detail-branch-stock-card" aria-label="Tồn kho theo chi nhánh">
                <div className="detail-section-heading">
                    <span className="detail-section-kicker">TỒN KHO TẠI TP. HỒ CHÍ MINH</span>
                    <h2 className="detail-publication-title">Tình trạng tại các chi nhánh</h2>
                </div>
                {branchStocks.length > 0 ? (
                    <div className="detail-branch-stock-list">
                        {branchStocks.map((branch) => {
                            const quantityAtBranch = Math.max(0, Number(branch.quantity) || 0);
                            return (
                                <div className="detail-branch-stock-item" key={branch.branch_id}>
                                    <div className="detail-branch-stock-meta">
                                        <strong>{branch.branch_name}</strong>
                                        <span>Mã chi nhánh: {branch.branch_code}</span>
                                        <span>{branch.branch_address || 'Chưa có địa chỉ chi nhánh'}</span>
                                    </div>
                                    <span className={quantityAtBranch > 0 ? 'detail-stock-note' : 'detail-badge-out'}>
                                        {quantityAtBranch > 0 ? `Còn ${quantityAtBranch} cuốn` : 'Tạm hết hàng'}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <p className="detail-branch-stock-empty">Hiện chưa có thông tin tồn kho tại các chi nhánh đang hoạt động.</p>
                )}
            </section>

            <section className="detail-description-card" aria-label="Mô tả sản phẩm">
                <div className="detail-section-heading">
                    <span className="detail-section-kicker">VỀ CUỐN SÁCH</span>
                    <h2 className="detail-publication-title">Mô tả sản phẩm</h2>
                </div>
                <div className="detail-desc">
                    {book.description || "Chưa có mô tả chi tiết cho ấn phẩm sách này."}
                </div>
            </section>

            <div id="book-reviews-section">
            <BookReviews
                key={`${book.id}-${initialReviewTab}`}
                bookId={book.id}
                currentUser={currentUser}
                onRequireLogin={onRequireLogin}
                initialTab={initialReviewTab}
                scrollToOwnReview={scrollToOwnReview}
            />
            </div>

            {relatedBooks.length > 0 ? (
                <div className="related-section">
                    <h2 className="related-title">Sách cùng thể loại gợi ý</h2>
                    <div className="books-grid">
                        {visibleRelatedBooks.map((relBook) => (
                            <BookCard
                                key={relBook.id}
                                book={relBook}
                                canShop={canShop}
                                onSelectBook={onSelectBook}
                            />
                        ))}
                    </div>
                    {relatedBooks.length > relatedPageSize && relatedTotalPages > 1 ? (
                        <div className="related-pagination" aria-label="Phân trang sách cùng thể loại">
                            <button
                                type="button"
                                className="related-pagination-btn"
                                disabled={relatedPage <= 1}
                                onPointerDown={(event) => event.preventDefault()}
                                onMouseDown={(event) => event.preventDefault()}
                                onFocus={(event) => event.currentTarget.blur()}
                                onClick={(event) => {
                                    event.currentTarget.blur();
                                    setRelatedPage((page) => Math.max(1, page - 1));
                                }}
                            >
                                ←
                            </button>
                            {Array.from({ length: relatedTotalPages }, (_, index) => index + 1).map((page) => (
                                <button
                                    type="button"
                                    key={page}
                                    className={`related-pagination-btn ${relatedPage === page ? 'active' : ''}`}
                                    onPointerDown={(event) => event.preventDefault()}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onFocus={(event) => event.currentTarget.blur()}
                                    onClick={(event) => {
                                        event.currentTarget.blur();
                                        setRelatedPage(page);
                                    }}
                                >
                                    {page}
                                </button>
                            ))}
                            <button
                                type="button"
                                className="related-pagination-btn"
                                disabled={relatedPage >= relatedTotalPages}
                                onPointerDown={(event) => event.preventDefault()}
                                onMouseDown={(event) => event.preventDefault()}
                                onFocus={(event) => event.currentTarget.blur()}
                                onClick={(event) => {
                                    event.currentTarget.blur();
                                    setRelatedPage((page) => Math.min(relatedTotalPages, page + 1));
                                }}
                            >
                                →
                            </button>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

export default BookDetail;
