import { mockStoreFor } from "../mocks/payment.mock";

let current = { id: "guest", isStudent: false };

export function setPaymentUser(id: string, isStudent: boolean) {
    current = { id, isStudent };
}

export const paymentUserId = () => current.id;
export const mockStore = () => mockStoreFor(current.id, current.isStudent);
