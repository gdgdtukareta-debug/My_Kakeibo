import { auth } from '@/lib/firebase';

export async function getAuthJsonHeaders(): Promise<Record<string, string>> {
    const currentUser = auth.currentUser;
    if (!currentUser) {
        throw new Error('ログイン状態を確認できませんでした。再度ログインしてください。');
    }
    const idToken = await currentUser.getIdToken();
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
    };
}
