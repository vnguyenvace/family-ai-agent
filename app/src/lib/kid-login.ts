import { supabase } from './supabase';

export { formatKidCode, isPin } from './kid-code';

export type KidRequest = { request_id: string; secret: string; nickname: string };
export type KidStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'not_found';

async function call<T>(body: Record<string, string>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('kid-login', { body });
  if (error) {
    // FunctionsHttpError keeps the response; our function sends { error: "friendly message" }.
    const message = await (error as { context?: Response }).context
      ?.json()
      .then((b: { error?: string }) => b.error)
      .catch(() => undefined);
    throw new Error(message ?? "Couldn't reach nBOT. Check your internet connection.");
  }
  return data as T;
}

/** Check the child's sign-in code and the family PIN, and ask the parents to approve. */
export async function kidRequest(kidCode: string, pin: string) {
  const req = await call<KidRequest>({ action: 'request', kid_code: kidCode.trim(), pin });
  rememberKidCode(kidCode);
  return req;
}

/** How the request is going; when a parent has approved, this signs the phone in. */
export async function kidStatus(req: KidRequest): Promise<KidStatus> {
  const res = await call<{ status: KidStatus; token_hash?: string }>({
    action: 'status',
    request_id: req.request_id,
    secret: req.secret,
  });
  if (res.status === 'approved' && res.token_hash) {
    const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: res.token_hash });
    if (error) throw new Error("Couldn't sign you in. Please ask again.");
  }
  return res.status;
}

const KID_CODE_KEY = 'nbot.kid.code';
/** Remember the child's code on this phone, so next time it's just the PIN. */
export const rememberedKidCode = () => localStorage.getItem(KID_CODE_KEY) ?? '';
const rememberKidCode = (code: string) => localStorage.setItem(KID_CODE_KEY, code.trim());
