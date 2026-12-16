import { OrderClient, type ShippingAddressInput } from "./orderClient";

const path = "/api/payments/stripe";

export class PaymentClient extends OrderClient {
	async options(token: string, cartId: string) {
		const data = await this.request(token, "GET", path, cartId);
		if (
			!data ||
			typeof data !== "object" ||
			!("enabled" in data) ||
			typeof data.enabled !== "boolean" ||
			!("pendingId" in data) ||
			(data.pendingId !== null && typeof data.pendingId !== "string")
		) {
			throw new Error("Invalid payment options");
		}
		return { enabled: data.enabled, pendingId: data.pendingId };
	}

	async start(
		token: string,
		cartId: string,
		address: ShippingAddressInput,
		shopOrigin: string,
	) {
		const data = await this.request(
			token,
			"POST",
			`${path}/checkout`,
			cartId,
			address,
			shopOrigin,
		);
		if (
			!data ||
			typeof data !== "object" ||
			!("url" in data) ||
			typeof data.url !== "string" ||
			new URL(data.url).origin !== "https://checkout.stripe.com"
		) {
			throw new Error("Invalid Stripe Checkout URL");
		}
		return data.url;
	}

	async status(token: string, id: string, cancel = false) {
		const action = cancel ? "cancel" : "status";
		const data = await this.request(
			token,
			cancel ? "POST" : "GET",
			`${path}/${action}/${encodeURIComponent(id)}`,
		);
		if (
			!data ||
			typeof data !== "object" ||
			!("status" in data) ||
			(data.status !== "paid" &&
				data.status !== "pending" &&
				data.status !== "cancelled" &&
				data.status !== "expired")
		) {
			throw new Error("Invalid payment status");
		}
		return data.status;
	}
}
