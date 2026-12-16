import { useEffect } from 'react'

export function useGuestStorageSync(storageKey, cleanItems, setItems) {
    useEffect(() => {
        const handleStorage = (e) => {
            if (e.key === storageKey) {
                try {
                    const next = JSON.parse(e.newValue || '[]');
                    setItems(cleanItems(next));
                } catch {
                    setItems([]);
                }
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, [storageKey, cleanItems, setItems]);
}

export function useEscapeClose(isOpen, onClose) {
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && isOpen) {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);
}
