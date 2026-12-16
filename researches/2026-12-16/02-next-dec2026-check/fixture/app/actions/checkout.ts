// @ts-nocheck — 점검기 테스트용 fixture (next 미설치)
"use server";
import { redirect } from "next/navigation";
export async function goToPayment(orderId: string) {
  redirect(`/pay/${orderId}`);
}
