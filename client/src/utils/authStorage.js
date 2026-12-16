const ACCESS_TOKEN_KEY = 'accessToken';
const USER_KEY = 'user';

/**
 * The token is written to both storages so a session survives a tab close when
 * the user asked to be remembered, and every reader must agree on one source.
 */
export function getAccessToken() {
    return sessionStorage.getItem(ACCESS_TOKEN_KEY) || localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function isAuthenticated() {
    return Boolean(getAccessToken());
}

export function saveSession({ accessToken, user }) {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (user) {
        localStorage.setItem(USER_KEY, JSON.stringify(user));
    }
}

export function clearSession() {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
}

/** Keeps this tab's sessionStorage in step with a token change made in another tab. */
export function mirrorTokenFromStorage(newValue) {
    if (newValue) {
        sessionStorage.setItem(ACCESS_TOKEN_KEY, newValue);
    } else {
        sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    }
}

export { ACCESS_TOKEN_KEY, USER_KEY };
