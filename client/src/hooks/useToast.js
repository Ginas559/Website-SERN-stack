import { useCallback, useEffect, useRef, useState } from 'react'

export function useToast({ defaultType = 'success', duration = 3000 } = {}) {
    const [toast, setToast] = useState(null);
    const timerRef = useRef(null);

    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);

    const triggerToast = useCallback((message, type = defaultType) => {
        if (timerRef.current) clearTimeout(timerRef.current);
        setToast({ message, type });
        timerRef.current = setTimeout(() => {
            setToast(null);
            timerRef.current = null;
        }, duration);
    }, [defaultType, duration]);

    return { toast, setToast, triggerToast };
}

export default useToast
