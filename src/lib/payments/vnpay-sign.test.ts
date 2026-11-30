import { describe, expect, it } from "vitest";

import {
  buildPaymentUrl,
  formatVnpDate,
  orderIdFromTxnRef,
  readResult,
  sign,
  signData,
  toOrderInfo,
  toTxnRef,
  toVnpAmount,
  verifySignature,
  vnpParams,
  type VnpParams,
} from "@/lib/payments/vnpay-sign";

const SECRET = "TESTSECRETTESTSECRETTESTSECRET12";
const ORDER_ID = "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9";

const request: VnpParams = {
  vnp_Version: "2.1.0",
  vnp_Command: "pay",
  vnp_TmnCode: "DEMO0001",
  vnp_Amount: "10000000",
  vnp_CurrCode: "VND",
  vnp_TxnRef: "1a2b3c4d5e6f40718293a4b5c6d7e8f9",
  vnp_OrderInfo: "Thread Co order 1a2b3c4d",
  vnp_OrderType: "other",
  vnp_Locale: "vn",
  vnp_ReturnUrl: "http://localhost:3000/payments/vnpay/return",
  vnp_IpAddr: "127.0.0.1",
  vnp_CreateDate: "20261130235959",
};

describe("VNPay signing (fixed vector)", () => {
  it("sorts keys and form-encodes values the way VNPay signs them", () => {
    expect(signData(request)).toBe(
      "vnp_Amount=10000000&vnp_Command=pay&vnp_CreateDate=20261130235959&vnp_CurrCode=VND&vnp_IpAddr=127.0.0.1" +
        "&vnp_Locale=vn&vnp_OrderInfo=Thread+Co+order+1a2b3c4d&vnp_OrderType=other" +
        "&vnp_ReturnUrl=http%3A%2F%2Flocalhost%3A3000%2Fpayments%2Fvnpay%2Freturn&vnp_TmnCode=DEMO0001" +
        "&vnp_TxnRef=1a2b3c4d5e6f40718293a4b5c6d7e8f9&vnp_Version=2.1.0",
    );
  });

  it("matches an HMAC-SHA512 computed independently (openssl dgst -sha512 -hmac)", () => {
    expect(sign(request, SECRET)).toBe(
      "39c0ee93ebfe208fe1ccec93da80318ce3d1fe1ceae0e4231ed5b4b6de854c2e63aa8d4f7816d1d13f84e298c77049d19b0d5f6b460e29a7634881684d15cdca",
    );
  });

  it("leaves vnp_SecureHash, vnp_SecureHashType and non-vnp keys out of the signature", () => {
    const withExtras = { ...request, vnp_SecureHash: "x", vnp_SecureHashType: "HmacSHA512", utm: "y" };
    expect(sign(withExtras, SECRET)).toBe(sign(request, SECRET));
  });
});

describe("round trip: payment URL → callback query", () => {
  const url = new URL(buildPaymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", request, SECRET));
  const params = vnpParams(url.searchParams);

  it("a URL the store built verifies, after the browser decodes it", () => {
    expect(params.vnp_OrderInfo).toBe("Thread Co order 1a2b3c4d");
    expect(verifySignature(params, SECRET)).toBe(true);
  });

  it("an uppercase hash is accepted", () => {
    expect(verifySignature({ ...params, vnp_SecureHash: params.vnp_SecureHash.toUpperCase() }, SECRET)).toBe(true);
  });

  it("any changed field, a wrong secret or a missing hash fails", () => {
    expect(verifySignature({ ...params, vnp_Amount: "100" }, SECRET)).toBe(false);
    expect(verifySignature(params, "another-secret")).toBe(false);
    expect(verifySignature({ ...params, vnp_SecureHash: "" }, SECRET)).toBe(false);
    expect(verifySignature({ ...params, vnp_SecureHash: "zz" }, SECRET)).toBe(false);
  });
});

describe("helpers", () => {
  it("amounts are VND × 100 and read back", () => {
    expect(toVnpAmount(125000)).toBe("12500000");
    expect(readResult({ vnp_Amount: "12500000" }).amountMinor).toBe(125000);
    expect(readResult({ vnp_Amount: "12500050" }).amountMinor).toBeNull();
    expect(readResult({ vnp_Amount: "-100" }).amountMinor).toBeNull();
  });

  it("the order id survives the TxnRef round trip", () => {
    expect(toTxnRef(ORDER_ID)).toBe("1a2b3c4d5e6f40718293a4b5c6d7e8f9");
    expect(orderIdFromTxnRef(toTxnRef(ORDER_ID))).toBe(ORDER_ID);
    expect(orderIdFromTxnRef("not-an-order")).toBeNull();
  });

  it("success needs both codes 00", () => {
    expect(readResult({ vnp_ResponseCode: "00", vnp_TransactionStatus: "00" }).success).toBe(true);
    expect(readResult({ vnp_ResponseCode: "24", vnp_TransactionStatus: "02" }).success).toBe(false);
    expect(readResult({ vnp_ResponseCode: "00", vnp_TransactionStatus: "01" }).success).toBe(false);
  });

  it("dates are Vietnam time", () => {
    expect(formatVnpDate(new Date("2026-11-30T16:59:59Z"))).toBe("20261130235959");
    expect(formatVnpDate(new Date("2026-11-30T17:00:00Z"))).toBe("20261201000000");
  });

  it("order info is plain ASCII", () => {
    expect(toOrderInfo("Thread & Co. order 1a2b3c4d")).toBe("Thread Co order 1a2b3c4d");
    expect(toOrderInfo("Đơn hàng số 5")).toBe("Don hang so 5");
    expect(toOrderInfo("&&&")).toBe("Order payment");
  });
});
