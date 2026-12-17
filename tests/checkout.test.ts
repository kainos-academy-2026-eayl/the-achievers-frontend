import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { OrderApiError } from "../src/clients/orderClient";
import { PaymentClient } from "../src/clients/paymentClient";
import type { Profile } from "../src/clients/profileClient";
import { ProductService } from "../src/services/productService";
import type { OrderViewModel } from "../src/services/orderService";

const profile: Profile = {
    name: "Customer",
    email: "customer@example.com",
    phone: null,
    creditBalance: 100000,
    createdAt: "2026-01-01T00:00:00.000Z",
    homeAddress: {
        label: null,
        addressLine1: "1 Cue Street",
        addressLine2: null,
        city: "Belfast",
        postcode: "BT1 1AA",
    },
    otherAddresses: [
        {
            label: "Work",
            addressLine1: "2 Office Park",
            addressLine2: null,
            city: "Belfast",
            postcode: "BT2 8LA",
        },
        {
            label: "Mum's house",
            addressLine1: "3 Green Road",
            addressLine2: "Flat 1",
            city: "Lisburn",
            postcode: "BT27 4AA",
        },
    ],
};

const order: OrderViewModel = {
    id: "order-123",
    reference: "ORD-ABC234",
    status: "placed",
    items: [
        {
            productId: "cue-1",
            name: "Maple Cue",
            price: "£10.00",
            quantity: 1,
            subtotal: "£10.00",
        },
    ],
    subtotal: "£10.00",
    shipping: "£4.99",
    total: "£14.99",
    shippingAddress: {
        addressLine1: "1 Cue Street",
        addressLine2: "",
        city: "Belfast",
        postcode: "BT1 1AA",
    },
    createdAt: "2026-10-29T12:00:00.000Z",
};

const accessToken = `header.${Buffer.from(
    JSON.stringify({
        sub: "1",
        iss: "the-achievers-backend",
        aud: "the-achievers-api",
        role: "user",
        exp: Math.floor(Date.now() / 1000) + 3600,
    }),
).toString("base64url")}.test-signature`;

function setup(usePaymentClient = false) {
    const payments = {
        options: vi.fn(async () => ({ enabled: true, pendingId: null })),
        start: vi.fn(async () => "https://checkout.stripe.com/c/pay/test"),
        status: vi.fn<() => Promise<"pending" | "paid" | "cancelled">>().mockResolvedValue("pending"),
    };
    const cart = {
        get: vi.fn(async () => ({
            items: [
                {
                    productId: "cue-1",
                    name: "Maple Cue",
                    price: "£10.00",
                    quantity: 1,
                    subtotal: "£10.00",
                },
            ],
            count: 1,
            total: "£10.00",
            shipping: "£4.99",
            grandTotal: "£14.99",
        })),
        add: vi.fn(async () => { }),
        update: vi.fn(async () => { }),
        remove: vi.fn(async () => { }),
    };
    const profiles = {
        get: vi.fn(async () => profile),
        update: vi.fn(),
    };
    const orders = {
        checkout: vi.fn(async () => order),
        get: vi.fn(async () => order),
        list: vi.fn(),
    };
    const products = new ProductService({ getAll: async () => [] });
    vi.spyOn(products, "getAll");
    const app = createApp(products, cart, profiles, orders, undefined, undefined, undefined, undefined, undefined,
        usePaymentClient ? new PaymentClient("http://localhost:3000") : payments);
    return { agent: request.agent(app), cart, orders, profiles, products, payments };
}

async function logIn(agent: ReturnType<typeof request.agent>) {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
            JSON.stringify({
                accessToken,
                tokenType: "Bearer",
                expiresIn: 3600,
                user: {
                    email: profile.email,
                    name: profile.name,
                    createdAt: profile.createdAt,
                },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    const response = await agent
        .post("/login")
        .type("form")
        .send({ email: profile.email, password: "LongEnoughPassword123" })
        .expect(303);
    await agent.get("/cart").expect(200);
    return response.headers.location;
}

const validPayment = {
    addressChoice: "home",
    paymentMethod: "credit",
};

afterEach(() => vi.restoreAllMocks());

describe("Checkout and order placement", () => {
    it.each([
        ["get", "/checkout"],
        ["post", "/checkout"],
        ["get", "/orders/order-123"],
    ] as const)("requires a logged-in customer for %s %s", async (method, path) => {
        const { agent, orders } = setup();
        const response = await agent[method](path);

        expect(response.status).toBe(303);
        expect(response.headers.location).toBe("/login");
        expect(orders.checkout).not.toHaveBeenCalled();
        expect(orders.get).not.toHaveBeenCalled();
    });

    it("prefills the saved address and offers Stripe and credit without collecting card details", async () => {
        const { agent } = setup();
        await logIn(agent);

        const response = await agent.get("/checkout");

        expect(response.status).toBe(200);
        expect(response.text).toContain("1 Cue Street");
        expect(response.text).toContain("Work");
        expect(response.text).toContain("Mum&#39;s house");
        expect(response.text).toContain("Enter a different address");
        expect(response.text).toMatch(/id="address-home"[^>]*checked/);
        expect(response.text).toContain('id="use-different-address" type="radio" name="addressChoice" value="different"');
        expect(response.text).toContain('id="saved-address-options" class="saved-address-options"');
        expect(response.text).toContain('<details class="different-address-disclosure">');
        expect(response.text).toContain('id="different-address-fields" class="checkout-address-fields"');
        expect(response.text).not.toContain('src="/js/checkout.js"');
        expect(response.text).toContain("£100,000.00");
        expect(response.text).toContain('name="paymentMethod" value="stripe"');
        expect(response.text).toContain('name="paymentMethod" value="credit"');
        expect(response.text).not.toMatch(/cardNumber|cardExpiry|cardCvc/);
        expect(response.headers["cache-control"]).toBe("no-store");
    });

    it("selects the different address option when no saved address is available", async () => {
        const { agent, profiles } = setup();
        await logIn(agent);
        profiles.get.mockResolvedValueOnce({
            ...profile,
            homeAddress: null,
            otherAddresses: [],
        });

        const response = await agent.get("/checkout");

        expect(response.status).toBe(200);
        expect(response.text).toContain(
            'id="use-different-address" type="radio" name="addressChoice" value="different" checked',
        );
        expect(response.text).toContain('<details class="different-address-disclosure" open>');
    });

    it("places an order to a selected saved alternate address", async () => {
        const { agent, orders } = setup();
        await logIn(agent);

        await agent
            .post("/checkout")
            .type("form")
            .send({ ...validPayment, addressChoice: "other-1" })
            .expect(303);

        expect(orders.checkout).toHaveBeenCalledWith(
            accessToken,
            expect.stringMatching(/^[0-9a-f-]{36}$/i),
            {
                addressLine1: "3 Green Road",
                addressLine2: "Flat 1",
                city: "Lisburn",
                postcode: "BT27 4AA",
            },
        );
    });

    it("places an order with the authenticated account and saved address", async () => {
        const { agent, orders, products, profiles } = setup();
        await logIn(agent);

        const placed = await agent
            .post("/checkout")
            .type("form")
            .send(validPayment)
            .expect(303);

        expect(placed.headers.location).toBe("/orders/order-123");
        expect(orders.checkout).toHaveBeenCalledWith(
            accessToken,
            expect.stringMatching(/^[0-9a-f-]{36}$/i),
            {
                addressLine1: "1 Cue Street",
                addressLine2: "",
                city: "Belfast",
                postcode: "BT1 1AA",
            },
        );
        profiles.get.mockResolvedValueOnce({ ...profile, creditBalance: 99985.01 });

        const confirmation = await agent.get(placed.headers.location);
        expect(confirmation.status).toBe(200);
        expect(confirmation.text).toContain("Thank you for your order");
        expect(confirmation.text).toContain("ORD-ABC234");
        expect(confirmation.text).toContain("Maple Cue");
        expect(confirmation.text).toContain("£99,985.01");
        expect(products.getAll).toHaveBeenCalledOnce();
    });

    it("uses a one-time address when selected", async () => {
        const { agent, orders } = setup();
        await logIn(agent);

        await agent
            .post("/checkout")
            .type("form")
            .send({
                ...validPayment,
                addressChoice: "different",
                differentAddressLine1: "8 Different Road",
                differentAddressLine2: "Flat 2",
                differentCity: "Lisburn",
                differentPostcode: "BT27 4AA",
            })
            .expect(303);

        expect(orders.checkout).toHaveBeenCalledWith(
            accessToken,
            expect.stringMatching(/^[0-9a-f-]{36}$/i),
            {
                addressLine1: "8 Different Road",
                addressLine2: "Flat 2",
                city: "Lisburn",
                postcode: "BT27 4AA",
            },
        );
    });

    it("keeps address options usable without client-side JavaScript", async () => {
        const { agent } = setup();
        await logIn(agent);

        const response = await agent
            .post("/checkout")
            .type("form")
            .send({
                ...validPayment,
                addressChoice: "different",
                differentAddressLine1: "",
                differentCity: "",
                differentPostcode: "",
            });

        expect(response.status).toBe(400);
        expect(response.text).toContain('id="saved-address-options" class="saved-address-options"');
        expect(response.text).toContain('id="different-address-fields" class="checkout-address-fields"');
        expect(response.text).not.toContain('id="saved-address-options" class="saved-address-options" disabled');
        expect(response.text).not.toContain('id="different-address-fields" class="checkout-address-fields" disabled');
    });

    it("shows a stock error and does not create an order", async () => {
        const { agent, orders } = setup();
        orders.checkout.mockRejectedValueOnce(
            new OrderApiError(409, "Not enough stock for Maple Cue"),
        );
        await logIn(agent);

        const response = await agent
            .post("/checkout")
            .type("form")
            .send(validPayment);

        expect(response.status).toBe(409);
        expect(response.text).toContain("Not enough stock for Maple Cue");
        expect(orders.get).not.toHaveBeenCalled();
    });

    it("refreshes the displayed account balance after insufficient credit", async () => {
        const { agent, orders, profiles } = setup();
        orders.checkout.mockRejectedValueOnce(
            new OrderApiError(409, "Insufficient account balance"),
        );
        profiles.get
            .mockResolvedValueOnce(profile)
            .mockResolvedValueOnce({ ...profile, creditBalance: 5 });
        await logIn(agent);

        const response = await agent
            .post("/checkout")
            .type("form")
            .send(validPayment);

        expect(response.status).toBe(409);
        expect(response.text).toContain("Insufficient account balance");
        expect(response.text).toContain("£5.00");
        expect(orders.checkout).toHaveBeenCalledOnce();
    });

    it("does not submit an order with an invalid payment method", async () => {
        const { agent, orders } = setup();
        await logIn(agent);

        const response = await agent
            .post("/checkout")
            .type("form")
            .send({ ...validPayment, paymentMethod: "invalid" });

        expect(response.status).toBe(400);
        expect(response.text).toContain("Choose a payment method.");
        expect(orders.checkout).not.toHaveBeenCalled();
    });

    it.each(["localhost:4173", "localhost:8000"])("sends the initiating shop %s to the Stripe API", async (host) => {
        const { agent } = setup(true);
        await logIn(agent);
        const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
            Response.json({ url: "https://checkout.stripe.com/c/pay/test" }),
        );
        await agent.post("/checkout").set("Host", host).type("form")
            .send({ ...validPayment, paymentMethod: "stripe" })
            .expect(303).expect("Location", "https://checkout.stripe.com/c/pay/test");
        expect(fetch).toHaveBeenLastCalledWith(expect.any(URL), expect.objectContaining({
            headers: expect.objectContaining({ Origin: `http://${host}` }),
        }));
    });

    it("redirects to Stripe and waits for backend confirmation without charging credit", async () => {
        const { agent, orders, payments } = setup();
        await logIn(agent);
        await agent.post("/checkout").type("form")
            .send({ ...validPayment, paymentMethod: "stripe" })
            .expect(303).expect("Location", "https://checkout.stripe.com/c/pay/test");
        expect(payments.start).toHaveBeenCalledWith(accessToken, expect.any(String),
            expect.objectContaining({ addressLine1: "1 Cue Street" }), expect.any(String));
        expect(orders.checkout).not.toHaveBeenCalled();
        await agent.get("/checkout/stripe/order-123").expect(200).expect(/Confirming your payment/);
        payments.status.mockResolvedValueOnce("paid");
        await agent.get("/checkout/stripe/order-123").expect(303).expect("Location", "/orders/order-123");
        orders.get.mockResolvedValueOnce({ ...order, paymentMethod: "stripe" });
        await agent.get("/orders/order-123").expect(200).expect(/Thank you for your order/)
            .expect(/ORD-ABC234/).expect(/Card via Stripe/);
    });

    it("resumes a Stripe return after login, then shows the verified order number", async () => {
        const { agent, payments, orders } = setup();
        const id = "144fffa2-1aba-4d77-aef8-e190c2e51649";
        const path = `/checkout/stripe/${id}`;
        await agent.get(path).expect(303).expect("Location", "/login");
        expect(payments.status).not.toHaveBeenCalled();
        expect(await logIn(agent)).toBe(path);
        payments.status.mockResolvedValueOnce("paid");
        orders.get.mockResolvedValueOnce({ ...order, id, paymentMethod: "stripe" });
        await agent.get(path).expect(303).expect("Location", `/orders/${id}`);
        await agent.get(`/orders/${id}`).expect(200).expect(/ORD-ABC234/);
        expect(orders.checkout).not.toHaveBeenCalled();
    });

    it("asks for confirmation before cancelling and returns to checkout", async () => {
        const { agent, payments } = setup();
        await logIn(agent);
        const path = "/checkout/stripe/order-123/cancel";
        await agent.get(path).expect(200).expect(/Cancel card payment/);
        expect(payments.status).toHaveBeenCalledWith(accessToken, "order-123", false);
        payments.status.mockResolvedValueOnce("cancelled");
        await agent.post(path).expect(303).expect("Location", "/checkout?payment=cancelled");
        expect(payments.status).toHaveBeenLastCalledWith(accessToken, "order-123", true);
    });

    it("keeps credit available without Stripe configuration", async () => {
        const { agent, payments } = setup();
        await logIn(agent);
        payments.options.mockResolvedValueOnce({ enabled: false, pendingId: null });
        const response = await agent.get("/checkout").expect(200);
        expect(response.text).not.toContain('value="stripe"');
        expect(response.text).toMatch(/value="credit"[^>]*checked/);
    });
});
