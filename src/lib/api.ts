import axios from "axios";
import { storage } from "./storage";
import { useAuthStore } from "@/store/useAuthStore";

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || "https://api.fajiri.org/v1",
    headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
    },
});

api.interceptors.request.use((config) => {
    const token = useAuthStore.getState().token || storage.get("fajiri_token");
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            useAuthStore.getState().logout();
            Optional: window.location.href = "/login";
        }
        return Promise.reject(error);
    },
);

export const authApi = {
    login: async (data: {
        email?: string;
        phone?: string;
        password: string;
    }) => {
        const loginData = { ...data };
        if (loginData.email) {
            loginData.email = loginData.email.trim().toLowerCase();
        }
        if (loginData.phone) {
            loginData.phone = loginData.phone.trim();
        }
        const response = await api.post("/auth/login", loginData);
        const user = response.data.data || {};
        if (user) {
            useAuthStore.getState().setUser(user);
        }
        return response;
    },

    verifyOtp: async (data: {
        identifier: string;
        channel: string;
        code: string;
    }) => {
        const verifyData = { ...data };
        if (verifyData.channel === "email") {
            verifyData.identifier = verifyData.identifier.trim().toLowerCase();
        } else {
            verifyData.identifier = verifyData.identifier.trim();
        }
        const response = await api.post("/auth/generate-token", verifyData);
        const { token } = response.data.data;
        useAuthStore.getState().setToken(token);
        await authApi.getCurrentUser(); // Fetch user data immediately
        return response;
    },

    verifyMagicLink: async (queryString: string) => {
        const response = await api.get(`/auth/magic-link/verify${queryString}`);
        const { token, user } = response.data.data;
        useAuthStore.getState().setToken(token);
        useAuthStore.getState().setUser(user);
        return response;
    },

    getPlans: async (accountType?: string, subAccountType?: string | null) => {
        const params: Record<string, any> = {};
        if (accountType) params.account_type = accountType;
        if (subAccountType) params.sub_account_type = subAccountType;

        const response = await api.get("/plans", {
            params,
        });
        return response;
    },

    sendOtp: async (data: { identifier: string; channel: string }) => {
        const otpData = { ...data };
        if (otpData.channel === "email") {
            otpData.identifier = otpData.identifier.trim().toLowerCase();
        }
        return await api.post("/otp/send", otpData);
    },

    verifyOtpGeneral: async (data: {
        identifier: string;
        channel: string;
        code: string;
    }) => {
        const verifyData = { ...data };
        if (verifyData.channel === "email") {
            verifyData.identifier = verifyData.identifier.trim().toLowerCase();
        }
        const response = await api.post("/otp/verify", verifyData);
        return response.data.data; // contains the token needed for change-password
    },

    changePassword: async (data: {
        token: string;
        password: string;
        password_confirmation: string;
    }) => {
        return await api.post("/auth/change-password", data);
    },

    loginWithGoogle: async () => {
        const response = await api.post("/google/generate-url", {
            callback_url: `${window.location.origin}/auth/google/callback`,
        });
        return response.data.url;
    },

    handleGoogleCallback: async (code: string) => {
        const response = await api.get(`/google/callback?code=${code}`);
        const { token, user } = response.data;
        useAuthStore.getState().setToken(token);
        useAuthStore.getState().setUser(user);
        return response;
    },

    getCurrentUser: async () => {
        const response = await api.get("/user");
        const user = response.data.data;
        useAuthStore.getState().setUser(user);
        return user;
    },

    updateProfile: async (data: any) => {
        const response = await api.put("/user/profile", data);
        await authApi.getCurrentUser(); // Refresh store
        return response.data;
    },

    getSubscriptions: async () => {
        const response = await api.get("/user/subscriptions");
        return response.data.data;
    },

    initializeSubscription: async (data: {
        plan_id: string;
        gateway?: string;
        payment_method?: string;
        currency?: string;
        success_url?: string;
        cancel_url?: string;
    }) => {
        const payload = {
            gateway: "paystack",
            payment_method: "paystack",
            ...data,
        };
        const response = await api.post("/plans/initialize-subscription", payload);
        return response;
    },

    register: async (data: any) => {
        const registerData = { ...data };
        if (registerData.email?.value) {
            registerData.email.value = registerData.email.value.trim().toLowerCase();
        }
        const response = await api.post("/auth/register", registerData);
        const { token, user } = response.data.data || {};
        if (token && user) {
            useAuthStore.getState().setToken(token);
            useAuthStore.getState().setUser(user);
        }
        return response;
    },

    getCountries: async () => {
        return await api.get("/countries");
    },
};

/** nuban = Nigeria, aba = US, local = any other domestic account, interac = Canada (Interac e-Transfer). */
export type AccountType = "nuban" | "aba" | "local" | "iban" | "swift" | "interac";

export interface WithdrawalAccount {
    id: number;
    account_type: AccountType;
    country: string | null;
    currency: string | null;
    bank_name: string | null;
    bank_code: string | null;
    account_name: string | null;
    account_number: string | null;
    routing_number: string | null;
    iban: string | null;
    swift_code: string | null;
    sort_code: string | null;
    bank_address: string | null;
    account_holder_address: string | null;
    /** Email or mobile number registered for Interac e-Transfer. */
    interac_contact: string | null;
}

export type WithdrawalAccountInput = Partial<Omit<WithdrawalAccount, "id">> & { pin: string };

export interface WithdrawalRequest {
    id: string;
    reference: string;
    amount: number;
    currency: string;
    status: "pending" | "approved" | "paid" | "rejected" | "cancelled";
    status_label: string;
    account: Partial<WithdrawalAccount>;
    payout_reference: string | null;
    rejection_reason: string | null;
    paid_at: string | null;
    created_at: string;
}

export interface Bank {
    name: string;
    code: string;
}

export interface WalletTransaction {
    id: string;
    amount: number | string;
    type: "deposit" | "withdrawal" | "transfer";
    currency: string;
    description: string | null;
    reference: string | null;
    status: "pending" | "completed" | "failed" | string;
    created_at: string;
}

export interface WalletTransactionPage {
    items: WalletTransaction[];
    currentPage: number;
    lastPage: number;
    total: number;
}

export const walletApi = {
    /** Every movement in the wallet, newest first, 10 per page. */
    getTransactions: async (page = 1): Promise<WalletTransactionPage> => {
        const response = await api.get("/user/transactions", { params: { page } });
        const meta = response.data.meta ?? {};
        return {
            items: response.data.data ?? [],
            currentPage: meta.current_page ?? page,
            lastPage: meta.last_page ?? 1,
            total: meta.total ?? 0,
        };
    },

    getAccount: async (): Promise<WithdrawalAccount | null> => {
        const response = await api.get("/withdrawals");
        const rows = response.data.data?.data ?? [];
        return rows[0] ?? null;
    },

    saveAccount: async (data: WithdrawalAccountInput, id?: number) => {
        const response = id
            ? await api.put(`/withdrawals/${id}`, data)
            : await api.post("/withdrawals", data);
        return response.data.data as WithdrawalAccount;
    },

    deleteAccount: async (id: number) => {
        await api.delete(`/withdrawals/${id}`);
    },

    getBanks: async (): Promise<Bank[]> => {
        const response = await api.get("/withdrawals/banks");
        return response.data.data ?? [];
    },

    resolveAccount: async (accountNumber: string, bankCode: string) => {
        const response = await api.get("/withdrawals/resolve-bank-account", {
            params: { account_number: accountNumber, bank_code: bankCode },
        });
        return response.data.data as { account_name?: string };
    },

    withdraw: async (data: { amount: number; pin: string; note?: string }) => {
        const response = await api.post("/withdrawals/withdraw", data);
        await authApi.getCurrentUser();
        return response.data.data as WithdrawalRequest;
    },

    getRequests: async (): Promise<WithdrawalRequest[]> => {
        const response = await api.get("/withdrawals/requests");
        return response.data.data ?? [];
    },

    cancelRequest: async (id: string) => {
        const response = await api.post(`/withdrawals/requests/${id}/cancel`);
        await authApi.getCurrentUser();
        return response.data.data as WithdrawalRequest;
    },

    setPin: async (data: { pin: string; pin_confirmation: string; current_pin?: string }) => {
        const response = await api.post("/user/pin", data);
        await authApi.getCurrentUser();
        return response.data;
    },
};

/** Reads the API's error message from a failed request. */
export function apiError(err: unknown, fallback: string): string {
    const data = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
    const firstFieldError = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined;
    return firstFieldError || data?.message || fallback;
}

export default api;

