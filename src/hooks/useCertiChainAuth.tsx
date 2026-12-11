import React, { createContext, useContext, useEffect, useState, useCallback } from "react";

export type UserRole = "inputter" | "admin";

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: { toString(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString(): string } }>;
  disconnect: () => Promise<void>;
  signMessage?: (message: Uint8Array, encoding?: string) => Promise<{ signature: Uint8Array }>;
  signTransaction?: (transaction: unknown) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  off?: (event: string, handler: (...args: unknown[]) => void) => void;
}

interface AuthContextValue {
  walletAddress: string | null;
  role: UserRole;
  isConnecting: boolean;
  error: string | null;
  connectWallet: (forcePicker?: boolean) => Promise<void>;
  switchAccount: () => Promise<void>;
  disconnectWallet: () => Promise<void>;
  signDevnetApproval: (batchId: string) => Promise<string>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const API_BASE = "http://localhost:3001";

function getPhantomProvider(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    phantom?: { solana?: PhantomProvider };
    solana?: PhantomProvider;
  };
  const provider = w.phantom?.solana ?? w.solana;
  return provider?.isPhantom ? provider : null;
}

export function CertiChainAuthProvider({ children }: { children: React.ReactNode }) {
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>("inputter");
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const resolveRoleFromBackend = useCallback(async (address: string | null) => {
    if (!address) {
      setRole("inputter");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/role`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-wallet-address": address,
        },
        body: JSON.stringify({ walletAddress: address }),
      });
      if (!res.ok) {
        setRole("inputter");
        return;
      }
      const data = await res.json();
      setRole(data.role === "admin" ? "admin" : "inputter");
    } catch {
      setRole("inputter");
    }
  }, []);

  const connectWallet = useCallback(
    async (forcePicker = false) => {
      setError(null);
      const provider = getPhantomProvider();
      if (!provider) {
        setError("Ekstensi Phantom tidak terdeteksi. Silakan install ekstensi Phantom terlebih dahulu.");
        return;
      }

      setIsConnecting(true);
      try {
        if (forcePicker && provider.publicKey) {
          await provider.disconnect().catch(() => {});
        }
        const resp = await provider.connect({ onlyIfTrusted: false });
        const addr = resp.publicKey.toString();
        setWalletAddress(addr);
        await resolveRoleFromBackend(addr);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal menghubungkan wallet Phantom.");
      } finally {
        setIsConnecting(false);
      }
    },
    [resolveRoleFromBackend]
  );

  const switchAccount = useCallback(async () => {
    await connectWallet(true);
  }, [connectWallet]);

  const disconnectWallet = useCallback(async () => {
    setError(null);
    const provider = getPhantomProvider();
    if (provider) {
      await provider.disconnect().catch(() => {});
    }
    setWalletAddress(null);
    setRole("inputter");
  }, []);

  const signDevnetApproval = useCallback(
    async (batchId: string): Promise<string> => {
      if (role !== "admin") {
        throw new Error("Hanya peran admin yang dapat menyetujui dan mencatat ke Solana Devnet.");
      }
      const provider = getPhantomProvider();
      if (!provider) {
        throw new Error("Wallet Phantom diperlukan untuk menandatangani persetujuan di Solana Devnet.");
      }

      const activeAddress = provider.publicKey?.toString() ?? walletAddress;
      if (!activeAddress) {
        const connected = await provider.connect({ onlyIfTrusted: false });
        setWalletAddress(connected.publicKey.toString());
      }

      const payloadText = `CertiChain Solana Devnet Approval | Batch: ${batchId} | Signer: ${
        provider.publicKey?.toString() ?? walletAddress
      } | Timestamp: ${Date.now()}`;

      if (provider.signMessage) {
        const encoded = new TextEncoder().encode(payloadText);
        const signed = await provider.signMessage(encoded, "utf8");
        return Array.from(signed.signature.slice(0, 16))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      }

      return `devnet_sig_${batchId}_${Date.now()}`;
    },
    [role, walletAddress]
  );

  useEffect(() => {
    const provider = getPhantomProvider();
    if (!provider?.on) return;

    const handleAccountChanged = (...args: unknown[]) => {
      const nextPubkey = args[0] as { toString?: () => string } | null;
      const nextAddr = nextPubkey?.toString ? nextPubkey.toString() : null;
      setWalletAddress(nextAddr);
      resolveRoleFromBackend(nextAddr);
    };

    provider.on("accountChanged", handleAccountChanged);
    return () => {
      provider.off?.("accountChanged", handleAccountChanged);
    };
  }, [resolveRoleFromBackend]);

  return (
    <AuthContext.Provider
      value={{
        walletAddress,
        role,
        isConnecting,
        error,
        connectWallet,
        switchAccount,
        disconnectWallet,
        signDevnetApproval,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useCertiChainAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useCertiChainAuth harus digunakan di dalam CertiChainAuthProvider");
  }
  return ctx;
}