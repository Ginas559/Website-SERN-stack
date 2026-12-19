import { useRef, useState } from 'react'

const LEFT_ODD_PATTERNS = [
    '0001101', '0011001', '0010011', '0111101', '0100011',
    '0110001', '0101111', '0111011', '0110111', '0001011'
];

const LEFT_EVEN_PATTERNS = [
    '0100111', '0110011', '0011011', '0100001', '0011101',
    '0111001', '0000101', '0010001', '0001001', '0010111'
];

const RIGHT_PATTERNS = [
    '1110010', '1100110', '1101100', '1000010', '1011100',
    '1001110', '1010000', '1000100', '1001000', '1110100'
];

const FIRST_DIGIT_PARITY = [
    'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
    'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'
];

const BARCODE_VIEWBOX_WIDTH = 113;
const BARCODE_VIEWBOX_HEIGHT = 82;
const BARCODE_EXPORT_WIDTH = 1130;
const BARCODE_EXPORT_HEIGHT = 820;

function getEan13Pattern(isbn) {
    const digits = String(isbn || '').replace(/\D/g, '');
    if (!/^\d{13}$/.test(digits) || !['978', '979'].includes(digits.slice(0, 3))) return null;

    const checksum = digits
        .slice(0, 12)
        .split('')
        .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    const expectedCheckDigit = (10 - (checksum % 10)) % 10;
    if (expectedCheckDigit !== Number(digits[12])) return null;

    const parity = FIRST_DIGIT_PARITY[Number(digits[0])];
    const left = digits
        .slice(1, 7)
        .split('')
        .map((digit, index) => (parity[index] === 'L' ? LEFT_ODD_PATTERNS : LEFT_EVEN_PATTERNS)[Number(digit)])
        .join('');
    const right = digits
        .slice(7)
        .split('')
        .map((digit) => RIGHT_PATTERNS[Number(digit)])
        .join('');

    return `101${left}01010${right}101`;
}

function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function getBarcodeSvgMarkup(svgElement) {
    const svg = svgElement.cloneNode(true)
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink')
    svg.setAttribute('width', String(BARCODE_EXPORT_WIDTH))
    svg.setAttribute('height', String(BARCODE_EXPORT_HEIGHT))
    svg.setAttribute('viewBox', `0 0 ${BARCODE_VIEWBOX_WIDTH} ${BARCODE_VIEWBOX_HEIGHT}`)
    svg.querySelectorAll('.detail-isbn-bar').forEach((bar) => {
        bar.setAttribute('fill', '#111111')
        bar.setAttribute('shape-rendering', 'crispEdges')
    })
    svg.querySelectorAll('.detail-isbn-barcode-caption, .detail-isbn-number').forEach((text) => {
        text.setAttribute('fill', '#111111')
        text.setAttribute('font-family', 'Arial, sans-serif')
    })
    svg.querySelectorAll('.detail-isbn-barcode-caption').forEach((text) => {
        text.setAttribute('font-size', '3.2px')
        text.setAttribute('font-weight', '700')
    })
    svg.querySelectorAll('.detail-isbn-number').forEach((text) => {
        text.setAttribute('font-size', '4.6px')
        text.setAttribute('font-weight', '700')
    })
    return new XMLSerializer().serializeToString(svg)
}

function IsbnBarcode({ isbn, showActions = false, exportErrorClassName = 'isbn-barcode-export-error' }) {
    const digits = String(isbn || '').replace(/\D/g, '');
    const pattern = getEan13Pattern(digits);
    const svgRef = useRef(null)
    const [exportError, setExportError] = useState('')
    const fileName = `isbn-${digits}`

    if (!pattern) return null;

    const handleDownloadSvg = () => {
        setExportError('')
        const markup = getBarcodeSvgMarkup(svgRef.current)
        downloadBlob(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), `${fileName}.svg`)
    }

    const handleDownloadPng = () => {
        setExportError('')
        const markup = getBarcodeSvgMarkup(svgRef.current)
        const image = new Image()
        image.onload = () => {
            const scale = 10
            const canvas = document.createElement('canvas')
            canvas.width = BARCODE_VIEWBOX_WIDTH * scale
            canvas.height = BARCODE_VIEWBOX_HEIGHT * scale
            const context = canvas.getContext('2d')
            context.fillStyle = '#ffffff'
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.drawImage(image, 0, 0, canvas.width, canvas.height)
            canvas.toBlob((blob) => {
                if (!blob) {
                    setExportError('Không thể tạo hình PNG mã vạch.')
                    return
                }
                downloadBlob(blob, `${fileName}.png`)
            }, 'image/png')
        }
        image.onerror = () => setExportError('Không thể tạo hình PNG mã vạch.')
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
    }

    const handlePrint = () => {
        setExportError('')
        const markup = getBarcodeSvgMarkup(svgRef.current)
        const printWindow = window.open('', '_blank', 'width=1000,height=760,resizable=yes,scrollbars=yes')
        if (!printWindow) {
            setExportError('Trình duyệt đã chặn cửa sổ in mã vạch.')
            return
        }
         printWindow.document.write(`<!doctype html><html><head><title>${fileName}</title><style>@page{size:A4 portrait;margin:14mm}html,body{margin:0;min-height:100%;font-family:Arial,sans-serif}body{display:flex;justify-content:center;align-items:flex-start;padding-top:12mm}svg{display:block;width:120mm;max-width:100%;height:auto}</style></head><body>${markup}</body></html>`)
        printWindow.document.close()
        printWindow.addEventListener('load', () => {
            printWindow.focus()
            printWindow.print()
        }, { once: true })
    }

    const barStart = 9;
    const moduleWidth = 1;
    const guardModules = new Set([0, 1, 2, 46, 48, 92, 93, 94]);

    return (
        <div className="detail-isbn-barcode" aria-label={`Mã vạch EAN-13 cho ISBN ${digits}`}>
            <div className="detail-isbn-barcode-label">Mã vạch ISBN-13</div>
            <svg
                ref={svgRef}
                className="detail-isbn-barcode-svg"
                width="452"
                height="328"
                viewBox={`0 0 ${BARCODE_VIEWBOX_WIDTH} ${BARCODE_VIEWBOX_HEIGHT}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={`ISBN ${digits}`}
            >
                <text x="56.5" y="8" textAnchor="middle" className="detail-isbn-barcode-caption">
                    ISBN {digits}
                </text>
                {pattern.split('').map((value, index) => value === '1' ? (
                    <rect
                        key={index}
                        x={barStart + index * moduleWidth}
                        y="13"
                        width={moduleWidth}
                        height={guardModules.has(index) ? 48 : 43}
                        className="detail-isbn-bar"
                    />
                ) : null)}
                <text x="5" y="73" textAnchor="middle" className="detail-isbn-number">
                    {digits[0]}
                </text>
                {digits.slice(1, 7).split('').map((digit, index) => (
                    <text key={`left-${index}`} x={15.5 + index * 7} y="73" textAnchor="middle" className="detail-isbn-number">
                        {digit}
                    </text>
                ))}
                {digits.slice(7).split('').map((digit, index) => (
                    <text key={`right-${index}`} x={62.5 + index * 7} y="73" textAnchor="middle" className="detail-isbn-number">
                        {digit}
                    </text>
                ))}
            </svg>
            {showActions ? (
                <div className="isbn-barcode-actions">
                    <button type="button" onClick={handleDownloadSvg}>Tải SVG</button>
                    <button type="button" onClick={handleDownloadPng}>Tải PNG</button>
                    <button type="button" onClick={handlePrint}>In</button>
                </div>
            ) : null}
            {showActions && exportError ? (
                <div className={exportErrorClassName} role="alert" aria-live="polite">
                    {exportError}
                </div>
            ) : null}
        </div>
    );
}

export default IsbnBarcode;
