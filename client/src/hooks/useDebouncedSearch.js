import { useEffect, useMemo, useState } from 'react'
import debounce from 'lodash.debounce'

export function useDebouncedSearch(search, onSearchChange, delay = 400) {
  const [localSearch, setLocalSearch] = useState(search)
  const [prevSearch, setPrevSearch] = useState(search)

  if (search !== prevSearch) {
    setPrevSearch(search)
    setLocalSearch(search)
  }

  const debouncedSearch = useMemo(
    () =>
      debounce((val) => {
        onSearchChange(val)
      }, delay),
    [onSearchChange, delay]
  )

  useEffect(() => {
    return () => {
      debouncedSearch.cancel()
    }
  }, [debouncedSearch])

  const handleInputChange = (e) => {
    const val = e.target.value
    setLocalSearch(val)
    debouncedSearch(val)
  }

  const resetSearch = () => {
    setLocalSearch('')
    debouncedSearch.cancel()
  }

  return {
    localSearch,
    handleInputChange,
    resetSearch,
    cancelSearch: debouncedSearch.cancel,
  }
}
