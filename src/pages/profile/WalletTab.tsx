import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Banknote, History, KeyRound, Landmark, Loader2, Pencil, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiError, walletApi } from "@/lib/api";
import type { AccountType, Bank, WalletTransaction, WithdrawalAccount, WithdrawalRequest } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";

const BRAND = "bg-[#002B49] hover:bg-[#001F35]";
const FIELD = "h-12 bg-slate-50";

const STATUS_STYLES: Record<WithdrawalRequest["status"], string> = {
    pending: "bg-amber-100 text-amber-700",
    approved: "bg-blue-100 text-blue-700",
    paid: "bg-green-100 text-green-700",
    rejected: "bg-red-100 text-red-700",
    cancelled: "bg-slate-100 text-slate-600",
};

function money(currency: string | null | undefined, amount: number | string | null | undefined) {
    return `${currency ?? ""} ${Number(amount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
}

function maskedAccount(account: Partial<WithdrawalAccount>) {
    if (account.account_type === "interac") return `Interac e-Transfer ${account.interac_contact ?? ""}`.trim();
    const value = account.account_number || account.iban || "";
    return value ? `•••• ${value.slice(-4)}` : "";
}

export default function WalletTab() {
    const { user } = useAuthStore();
    const [account, setAccount] = useState<WithdrawalAccount | null>(null);
    const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(false);

    useEffect(() => {
        let active = true;
        Promise.all([walletApi.getAccount(), walletApi.getRequests()])
            .then(([acc, reqs]) => {
                if (!active) return;
                setAccount(acc);
                setRequests(reqs);
            })
            .catch((err) => active && toast.error(apiError(err, "Could not load your wallet.")))
            .finally(() => active && setLoading(false));
        return () => {
            active = false;
        };
    }, []);

    const currency = user?.wallet?.currency || user?.preferred_currency_code || "";
    const balance = Number(user?.wallet?.balance ?? 0);
    const hasPin = Boolean(user?.has_pin);
    const openRequest = requests.find((r) => r.status === "pending" || r.status === "approved");

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 className="animate-spin h-8 w-8 text-[#002B49]" />
            </div>
        );
    }

    return (
        <div className="space-y-8">
            <div className="rounded-2xl bg-[#002B49] text-white p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6 shadow-xl shadow-[#002B49]/10">
                <div className="flex items-center gap-4">
                    <div className="h-14 w-14 rounded-2xl bg-white/10 flex items-center justify-center">
                        <Wallet size={28} />
                    </div>
                    <div>
                        <p className="text-sm text-white/70 font-medium">Available balance</p>
                        <p className="text-3xl font-black tracking-tight">{money(currency, balance)}</p>
                    </div>
                </div>
                {Number(user?.wallet?.withdrawal_total) > 0 && (
                    <p className="text-sm text-white/70">
                        Withdrawn so far: <span className="font-bold text-white">{money(currency, user?.wallet?.withdrawal_total)}</span>
                    </p>
                )}
            </div>

            {!hasPin && <PinCard />}

            <Card className="border-slate-100 shadow-sm rounded-2xl overflow-hidden">
                <CardHeader className="bg-white border-b border-slate-50 p-6">
                    <CardTitle className="text-xl font-bold flex items-center gap-2">
                        <Landmark size={20} /> Bank account
                    </CardTitle>
                    <CardDescription>
                        Where we send your withdrawals. Our team pays each request by bank transfer.
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-8">
                    {account && !editing ? (
                        <AccountSummary
                            account={account}
                            locked={Boolean(openRequest)}
                            onEdit={() => setEditing(true)}
                            onDeleted={() => setAccount(null)}
                        />
                    ) : (
                        <AccountForm
                            existing={account}
                            hasPin={hasPin}
                            onCancel={account ? () => setEditing(false) : undefined}
                            onSaved={(saved) => {
                                setAccount(saved);
                                setEditing(false);
                            }}
                        />
                    )}
                </CardContent>
            </Card>

            <Card className="border-slate-100 shadow-sm rounded-2xl overflow-hidden">
                <CardHeader className="bg-white border-b border-slate-50 p-6">
                    <CardTitle className="text-xl font-bold flex items-center gap-2">
                        <Banknote size={20} /> Withdraw
                    </CardTitle>
                    <CardDescription>
                        Your request is reviewed and paid to your bank account. The amount is held from your balance until then.
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-8">
                    <WithdrawForm
                        currency={currency}
                        balance={balance}
                        blockedReason={
                            !account
                                ? "Add a bank account first."
                                : !hasPin
                                  ? "Set your transaction PIN first."
                                  : openRequest
                                    ? `You already have a request in progress (${openRequest.reference}).`
                                    : null
                        }
                        onSubmitted={(created) => setRequests((prev) => [created, ...prev])}
                    />
                </CardContent>
            </Card>

            <WalletHistory />

            <RequestHistory
                requests={requests}
                onCancelled={(updated) => setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))}
            />
        </div>
    );
}

function PinCard() {
    const [pin, setPin] = useState("");
    const [confirm, setConfirm] = useState("");
    const [saving, setSaving] = useState(false);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (!/^\d{4}$/.test(pin)) return toast.error("Your PIN must be 4 digits.");
        if (pin !== confirm) return toast.error("The PINs do not match.");
        setSaving(true);
        try {
            await walletApi.setPin({ pin, pin_confirmation: confirm });
            toast.success("Transaction PIN set.");
        } catch (err) {
            toast.error(apiError(err, "Could not set your PIN."));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card className="border-slate-100 shadow-sm rounded-2xl overflow-hidden">
            <CardHeader className="bg-white border-b border-slate-50 p-6">
                <CardTitle className="text-xl font-bold flex items-center gap-2">
                    <KeyRound size={20} /> Set your transaction PIN
                </CardTitle>
                <CardDescription>You'll use this 4-digit PIN to add a bank account and confirm withdrawals.</CardDescription>
            </CardHeader>
            <CardContent className="p-8">
                <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-4 items-end">
                    <PinInput id="new-pin" label="PIN" value={pin} onChange={setPin} />
                    <PinInput id="confirm-pin" label="Confirm PIN" value={confirm} onChange={setConfirm} />
                    <Button type="submit" disabled={saving} className={`${BRAND} h-12 px-8 rounded-xl font-bold`}>
                        {saving ? <Loader2 className="animate-spin" /> : "Save PIN"}
                    </Button>
                </form>
            </CardContent>
        </Card>
    );
}

function PinInput({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={value}
                onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                className={`${FIELD} tracking-[0.5em]`}
            />
        </div>
    );
}

function AccountSummary({
    account,
    locked,
    onEdit,
    onDeleted,
}: {
    account: WithdrawalAccount;
    locked: boolean;
    onEdit: () => void;
    onDeleted: () => void;
}) {
    const [deleting, setDeleting] = useState(false);

    const remove = async () => {
        if (!window.confirm("Remove this bank account?")) return;
        setDeleting(true);
        try {
            await walletApi.deleteAccount(account.id);
            toast.success("Bank account removed.");
            onDeleted();
        } catch (err) {
            toast.error(apiError(err, "Could not remove the bank account."));
        } finally {
            setDeleting(false);
        }
    };

    const rows: [string, string | null][] = [
        ["Account name", account.account_name],
        ["Interac e-Transfer", account.account_type === "interac" ? account.interac_contact : null],
        ["Bank", account.bank_name],
        ["Account number", account.account_number],
        ["IBAN", account.iban],
        ["SWIFT / BIC", account.swift_code],
        ["Routing number", account.routing_number],
        ["Sort code", account.sort_code],
        ["Country", account.country],
        ["Currency", account.currency],
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-6">
                {rows
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                        <div key={label}>
                            <p className="text-sm text-slate-500 font-medium">{label}</p>
                            <p className="font-semibold text-slate-900 break-all">{value}</p>
                        </div>
                    ))}
            </div>
            {locked ? (
                <p className="text-sm text-slate-500">You can change your bank account once your current withdrawal is finished.</p>
            ) : (
                <div className="flex flex-wrap gap-3">
                    <Button variant="outline" onClick={onEdit} className="h-11 rounded-xl font-bold border-slate-200 text-[#002B49] gap-2">
                        <Pencil size={16} /> Edit
                    </Button>
                    <Button variant="outline" onClick={remove} disabled={deleting} className="h-11 rounded-xl font-bold border-slate-200 text-red-600 gap-2">
                        {deleting ? <Loader2 className="animate-spin" size={16} /> : <Trash2 size={16} />} Remove
                    </Button>
                </div>
            )}
        </div>
    );
}

type AccountFields = {
    account_type: AccountType;
    account_name: string;
    bank_name: string;
    bank_code: string;
    account_number: string;
    routing_number: string;
    sort_code: string;
    iban: string;
    swift_code: string;
    bank_address: string;
    account_holder_address: string;
    interac_contact: string;
};

function AccountForm({
    existing,
    hasPin,
    onSaved,
    onCancel,
}: {
    existing: WithdrawalAccount | null;
    hasPin: boolean;
    onSaved: (account: WithdrawalAccount) => void;
    onCancel?: () => void;
}) {
    const { user } = useAuthStore();
    const country: string = (existing?.country || user?.country_data?.iso2 || "").toUpperCase();
    const isNigeria = country === "NG";
    const allowsInterac = country === "CA";
    // The domestic option is named after the country's routing scheme.
    const domestic: AccountType = isNigeria ? "nuban" : country === "US" ? "aba" : "local";

    const [fields, setFields] = useState<AccountFields>({
        account_type: !existing?.account_type || existing.account_type === "local" ? domestic : existing.account_type,
        account_name: existing?.account_name ?? "",
        bank_name: existing?.bank_name ?? "",
        bank_code: existing?.bank_code ?? "",
        account_number: existing?.account_number ?? "",
        routing_number: existing?.routing_number ?? "",
        sort_code: existing?.sort_code ?? "",
        iban: existing?.iban ?? "",
        swift_code: existing?.swift_code ?? "",
        bank_address: existing?.bank_address ?? "",
        account_holder_address: existing?.account_holder_address ?? "",
        interac_contact: existing?.interac_contact ?? "",
    });
    const [pin, setPin] = useState("");
    const [saving, setSaving] = useState(false);
    const [banks, setBanks] = useState<Bank[]>([]);
    const [resolving, setResolving] = useState(false);

    const set = (key: keyof AccountFields, value: string) => setFields((prev) => ({ ...prev, [key]: value }));
    const type = fields.account_type;
    const isInterac = type === "interac";
    const isDomestic = type === "nuban" || type === "aba" || type === "local" || isInterac;
    const usesNigerianBanks = type === "nuban";

    useEffect(() => {
        if (!usesNigerianBanks || banks.length) return;
        walletApi.getBanks().then(setBanks).catch(() => setBanks([]));
    }, [usesNigerianBanks, banks.length]);

    // Nigerian accounts: look up the account name as soon as the number is complete.
    const lookUpName = (accountNumber: string, bankCode: string) => {
        if (!usesNigerianBanks || accountNumber.length !== 10 || !bankCode) return;
        setResolving(true);
        walletApi
            .resolveAccount(accountNumber, bankCode)
            .then((res) => {
                if (res?.account_name) set("account_name", res.account_name);
            })
            .catch(() => undefined)
            .finally(() => setResolving(false));
    };

    const sortedBanks = useMemo(() => [...banks].sort((a, b) => a.name.localeCompare(b.name)), [banks]);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (!hasPin) return toast.error("Set your transaction PIN first.");
        setSaving(true);
        try {
            const payload = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== "")) as Partial<AccountFields>;
            const saved = await walletApi.saveAccount({ ...payload, country, pin }, existing?.id);
            toast.success(existing ? "Bank account updated." : "Bank account added.");
            onSaved(saved);
        } catch (err) {
            toast.error(apiError(err, "Could not save the bank account."));
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={submit} className="space-y-6">
            <div className="space-y-2">
                <Label>Account type</Label>
                <div className={`grid grid-cols-1 gap-2 ${allowsInterac ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}`}>
                    {(
                        [
                            [
                                domestic,
                                "Local bank",
                                domestic === "nuban"
                                    ? "Nigerian bank (NUBAN)"
                                    : domestic === "aba"
                                      ? "US bank (ABA routing number)"
                                      : "Account number in your country",
                            ],
                            ...(allowsInterac ? [["interac", "Interac", "e-Transfer to your email or phone"]] : []),
                            ["iban", "IBAN", "Europe, UK, Middle East"],
                            ["swift", "International", "SWIFT / wire transfer"],
                        ] as [AccountType, string, string][]
                    ).map(([value, label, hint]) => (
                        <button
                            type="button"
                            key={value}
                            onClick={() => set("account_type", value)}
                            className={`text-left rounded-xl border-2 p-3 transition-all ${
                                type === value ? "border-[#002B49] bg-[#002B49]/5" : "border-slate-100 hover:border-slate-200"
                            }`}
                        >
                            <p className="font-bold text-sm text-slate-900">{label}</p>
                            <p className="text-xs text-slate-500">{hint}</p>
                        </button>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {isInterac ? (
                    <TextField
                        id="interac_contact"
                        label="Interac e-Transfer email or mobile number"
                        value={fields.interac_contact}
                        onChange={(v) => set("interac_contact", v)}
                        placeholder="you@example.com or 416 555 0123"
                    />
                ) : usesNigerianBanks ? (
                    <div className="space-y-2">
                        <Label htmlFor="bank">Bank</Label>
                        <select
                            id="bank"
                            value={fields.bank_code}
                            onChange={(e) => {
                                const bank = sortedBanks.find((b) => b.code === e.target.value);
                                setFields((prev) => ({ ...prev, bank_code: e.target.value, bank_name: bank?.name ?? "" }));
                                lookUpName(fields.account_number, e.target.value);
                            }}
                            className={`${FIELD} w-full rounded-md border border-input px-3 text-sm`}
                        >
                            <option value="">{sortedBanks.length ? "Select your bank" : "Loading banks…"}</option>
                            {sortedBanks.map((bank) => (
                                <option key={bank.code} value={bank.code}>
                                    {bank.name}
                                </option>
                            ))}
                        </select>
                    </div>
                ) : (
                    <TextField id="bank_name" label="Bank name" value={fields.bank_name} onChange={(v) => set("bank_name", v)} />
                )}

                {type !== "iban" && !isInterac && (
                    <TextField
                        id="account_number"
                        label="Account number"
                        value={fields.account_number}
                        onChange={(v) => {
                            const next = usesNigerianBanks ? v.replace(/\D/g, "").slice(0, 10) : v;
                            set("account_number", next);
                            lookUpName(next, fields.bank_code);
                        }}
                        inputMode={usesNigerianBanks ? "numeric" : undefined}
                    />
                )}

                {type === "iban" && (
                    <TextField id="iban" label="IBAN" value={fields.iban} onChange={(v) => set("iban", v.toUpperCase())} placeholder="DE89 3704 0044 0532 0130 00" />
                )}

                {!isDomestic && (
                    <TextField id="swift_code" label="SWIFT / BIC" value={fields.swift_code} onChange={(v) => set("swift_code", v.toUpperCase())} placeholder="COBADEFFXXX" />
                )}

                {type === "swift" && (
                    <TextField
                        id="routing_number"
                        label="Routing / transit number (if any)"
                        value={fields.routing_number}
                        onChange={(v) => set("routing_number", v)}
                        placeholder="e.g. 021000021 (US) or 11000-000 (Canada)"
                    />
                )}

                {type === "aba" && (
                    <TextField
                        id="routing_number"
                        label="ABA routing number"
                        value={fields.routing_number}
                        onChange={(v) => set("routing_number", v.replace(/\D/g, "").slice(0, 9))}
                        inputMode="numeric"
                        placeholder="021000021"
                    />
                )}

                {type === "local" && (
                    <>
                        <TextField id="routing_number" label="Routing / transit number (if any)" value={fields.routing_number} onChange={(v) => set("routing_number", v)} />
                        <TextField id="sort_code" label="Sort code / branch code (if any)" value={fields.sort_code} onChange={(v) => set("sort_code", v)} />
                    </>
                )}

                <div className="space-y-2">
                    <Label htmlFor="account_name">Account holder name</Label>
                    <div className="relative">
                        <Input
                            id="account_name"
                            value={fields.account_name}
                            onChange={(e) => set("account_name", e.target.value)}
                            className={FIELD}
                        />
                        {resolving && <Loader2 className="animate-spin absolute right-3 top-3.5 text-slate-400" size={18} />}
                    </div>
                </div>

                {!isDomestic && (
                    <>
                        <TextField id="bank_address" label="Bank address (optional)" value={fields.bank_address} onChange={(v) => set("bank_address", v)} />
                        <TextField id="account_holder_address" label="Your address (optional)" value={fields.account_holder_address} onChange={(v) => set("account_holder_address", v)} />
                    </>
                )}

                <PinInput id="account-pin" label="Transaction PIN" value={pin} onChange={setPin} />
            </div>

            <div className="flex justify-end gap-3">
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel} className="h-12 px-6 rounded-xl font-bold border-slate-200">
                        Cancel
                    </Button>
                )}
                <Button type="submit" disabled={saving || pin.length !== 4} className={`${BRAND} h-12 px-8 rounded-xl font-bold`}>
                    {saving ? <Loader2 className="animate-spin" /> : existing ? "Save changes" : "Add bank account"}
                </Button>
            </div>
        </form>
    );
}

function TextField({
    id,
    label,
    value,
    onChange,
    placeholder,
    inputMode,
}: {
    id: string;
    label: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    inputMode?: "numeric";
}) {
    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{label}</Label>
            <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} inputMode={inputMode} className={FIELD} />
        </div>
    );
}

function WithdrawForm({
    currency,
    balance,
    blockedReason,
    onSubmitted,
}: {
    currency: string;
    balance: number;
    blockedReason: string | null;
    onSubmitted: (request: WithdrawalRequest) => void;
}) {
    const [amount, setAmount] = useState("");
    const [pin, setPin] = useState("");
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const value = Number(amount);
    const invalid = !value || value <= 0 || value > balance || pin.length !== 4;

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (invalid || blockedReason) return;
        setSubmitting(true);
        try {
            const created = await walletApi.withdraw({ amount: value, pin, note: note || undefined });
            toast.success("Withdrawal requested. We'll let you know when it's paid.");
            setAmount("");
            setPin("");
            setNote("");
            onSubmitted(created);
        } catch (err) {
            toast.error(apiError(err, "Could not submit your withdrawal."));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form onSubmit={submit} className="space-y-6">
            {blockedReason && <p className="text-sm font-medium text-slate-500">{blockedReason}</p>}
            <fieldset disabled={Boolean(blockedReason)} className="grid grid-cols-1 md:grid-cols-2 gap-6 disabled:opacity-60">
                <div className="space-y-2">
                    <Label htmlFor="amount">Amount ({currency})</Label>
                    <Input
                        id="amount"
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        className={FIELD}
                    />
                    <div className="flex items-center justify-between text-xs">
                        <span className={value > balance ? "text-red-600 font-semibold" : "text-slate-500"}>
                            {value > balance ? "More than your balance" : `Available: ${money(currency, balance)}`}
                        </span>
                        <button type="button" onClick={() => setAmount(String(balance))} className="font-bold text-[#002B49] hover:underline">
                            Withdraw all
                        </button>
                    </div>
                </div>
                <PinInput id="withdraw-pin" label="Transaction PIN" value={pin} onChange={setPin} />
                <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="note">Note for our team (optional)</Label>
                    <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={FIELD} />
                </div>
            </fieldset>
            <div className="flex justify-end">
                <Button type="submit" disabled={Boolean(blockedReason) || invalid || submitting} className={`${BRAND} h-12 px-8 rounded-xl font-bold`}>
                    {submitting ? <Loader2 className="animate-spin" /> : "Request withdrawal"}
                </Button>
            </div>
        </form>
    );
}

const TRANSACTION_STATUS_STYLES: Record<string, string> = {
    pending: "bg-amber-100 text-amber-700",
    completed: "bg-green-100 text-green-700",
    failed: "bg-red-100 text-red-700",
};

function WalletHistory() {
    const { user } = useAuthStore();
    const [items, setItems] = useState<WalletTransaction[]>([]);
    const [page, setPage] = useState(1);
    const [lastPage, setLastPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [failed, setFailed] = useState(false);

    // Reload when the balance changes (a withdrawal or cancellation).
    const balance = user?.wallet?.balance;

    useEffect(() => {
        // A reload keeps the current list on screen until the new one arrives.
        let active = true;
        walletApi
            .getTransactions(1)
            .then((res) => {
                if (!active) return;
                setFailed(false);
                setItems(res.items);
                setPage(res.currentPage);
                setLastPage(res.lastPage);
            })
            .catch(() => active && setFailed(true))
            .finally(() => active && setLoading(false));
        return () => {
            active = false;
        };
    }, [balance]);

    const loadMore = async () => {
        setLoadingMore(true);
        try {
            const res = await walletApi.getTransactions(page + 1);
            setItems((prev) => [...prev, ...res.items.filter((t) => !prev.some((p) => p.id === t.id))]);
            setPage(res.currentPage);
            setLastPage(res.lastPage);
        } catch (err) {
            toast.error(apiError(err, "Could not load more history."));
        } finally {
            setLoadingMore(false);
        }
    };

    return (
        <Card className="border-slate-100 shadow-sm rounded-2xl overflow-hidden">
            <CardHeader className="bg-white border-b border-slate-50 p-6">
                <CardTitle className="text-xl font-bold flex items-center gap-2">
                    <History size={20} /> Wallet history
                </CardTitle>
                <CardDescription>
                    Every payment into and out of your wallet. Pending amounts aren&apos;t in your balance yet.
                </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
                {loading ? (
                    <div className="flex items-center justify-center py-12">
                        <Loader2 className="animate-spin h-6 w-6 text-[#002B49]" />
                    </div>
                ) : failed ? (
                    <p className="text-center text-slate-500 font-medium py-12">Could not load your wallet history.</p>
                ) : items.length === 0 ? (
                    <p className="text-center text-slate-500 font-medium py-12">No wallet activity yet.</p>
                ) : (
                    <>
                        <ul className="divide-y divide-slate-50">
                            {items.map((t) => (
                                <TransactionRow key={t.id} transaction={t} />
                            ))}
                        </ul>
                        {page < lastPage && (
                            <div className="p-4 flex justify-center border-t border-slate-50">
                                <Button
                                    variant="outline"
                                    onClick={loadMore}
                                    disabled={loadingMore}
                                    className="rounded-xl border-slate-200 font-bold"
                                >
                                    {loadingMore && <Loader2 className="animate-spin mr-2" size={14} />}
                                    Show more
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </CardContent>
        </Card>
    );
}

function TransactionRow({ transaction: t }: { transaction: WalletTransaction }) {
    const incoming = t.type === "deposit";
    const pending = t.status === "pending";
    const isReferral = t.description === "Referral bonus";

    return (
        <li className="px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
                <div
                    className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                        incoming ? "bg-green-50 text-green-600" : "bg-red-50 text-red-600"
                    }`}
                >
                    {incoming ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                </div>
                <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{t.description || (incoming ? "Money in" : "Money out")}</p>
                    <p className="text-xs text-slate-500 truncate">
                        {new Date(t.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                        {t.reference && (
                            <>
                                {" · "}
                                <span className="font-mono">{t.reference}</span>
                            </>
                        )}
                    </p>
                    {pending && isReferral && (
                        <p className="text-xs text-amber-700 mt-1">Paid once the person you referred activates a paid membership.</p>
                    )}
                </div>
            </div>
            <div className="text-right shrink-0 space-y-1">
                <p className={`font-bold ${pending ? "text-slate-400" : incoming ? "text-green-600" : "text-slate-900"}`}>
                    {incoming ? "+" : "−"}
                    {money(t.currency, t.amount)}
                </p>
                <Badge
                    className={`${TRANSACTION_STATUS_STYLES[t.status] ?? "bg-slate-100 text-slate-600"} border-0 font-bold px-2 uppercase text-[10px]`}
                >
                    {t.status}
                </Badge>
            </div>
        </li>
    );
}

function RequestHistory({ requests, onCancelled }: { requests: WithdrawalRequest[]; onCancelled: (r: WithdrawalRequest) => void }) {
    const [cancelling, setCancelling] = useState<string | null>(null);

    const cancel = async (request: WithdrawalRequest) => {
        if (!window.confirm(`Cancel withdrawal ${request.reference}? The money goes back to your wallet.`)) return;
        setCancelling(request.id);
        try {
            onCancelled(await walletApi.cancelRequest(request.id));
            toast.success("Withdrawal cancelled.");
        } catch (err) {
            toast.error(apiError(err, "Could not cancel the withdrawal."));
        } finally {
            setCancelling(null);
        }
    };

    return (
        <Card className="border-slate-100 shadow-sm rounded-2xl overflow-hidden">
            <CardHeader className="bg-white border-b border-slate-50 p-6">
                <CardTitle className="text-xl font-bold">Withdrawal history</CardTitle>
                <CardDescription>Track each request until it's paid.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
                {requests.length === 0 ? (
                    <p className="text-center text-slate-500 font-medium py-12">No withdrawals yet.</p>
                ) : (
                    <ul className="divide-y divide-slate-50">
                        {requests.map((r) => (
                            <li key={r.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-900">{money(r.currency, r.amount)}</p>
                                    <p className="text-xs text-slate-500 truncate">
                                        {new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                        {" · "}
                                        {r.account?.bank_name} {maskedAccount(r.account ?? {})}
                                        {" · "}
                                        <span className="font-mono">{r.reference}</span>
                                    </p>
                                    {r.status === "rejected" && r.rejection_reason && (
                                        <p className="text-xs text-red-600 mt-1">Reason: {r.rejection_reason}</p>
                                    )}
                                    {r.status === "paid" && r.payout_reference && (
                                        <p className="text-xs text-green-700 mt-1">Bank reference: {r.payout_reference}</p>
                                    )}
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                    <Badge className={`${STATUS_STYLES[r.status]} border-0 font-bold px-2 uppercase text-[10px]`}>{r.status}</Badge>
                                    {r.status === "pending" && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => cancel(r)}
                                            disabled={cancelling === r.id}
                                            className="h-8 rounded-lg border-slate-200 text-xs font-bold"
                                        >
                                            {cancelling === r.id ? <Loader2 className="animate-spin" size={14} /> : "Cancel"}
                                        </Button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    );
}
