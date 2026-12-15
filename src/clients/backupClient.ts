export class BackupApiError extends Error {
	constructor(
		readonly status: number,
		readonly reason?: string,
	) {
		super(`Backup request failed with status ${status}`);
	}
}

export interface RestoreSummary {
	users: number;
	products: number;
	orders: number;
	reviews: number;
}

// Key derivation plus a full table rewrite takes far longer than a normal call.
const TIMEOUT_MS = 60_000;

async function readReason(response: Response): Promise<string | undefined> {
	try {
		const body: unknown = await response.json();
		return typeof body === "object" &&
			body !== null &&
			"error" in body &&
			typeof body.error === "string"
			? body.error
			: undefined;
	} catch {
		return undefined;
	}
}

function isCount(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export class BackupClient {
	constructor(private readonly baseUrl: string) {}

	async download(
		passphrase: string,
		accessToken: string,
		extraHeaders: Record<string, string> = {},
	): Promise<string> {
		const response = await fetch(new URL("/api/admin/backup", this.baseUrl), {
			method: "POST",
			headers: {
				Authorization: `Bearer ${accessToken}`,
				"Content-Type": "application/json",
				...extraHeaders,
			},
			body: JSON.stringify({ passphrase }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (response.status !== 200) {
			throw new BackupApiError(response.status, await readReason(response));
		}
		return response.text();
	}

	async restore(
		passphrase: string,
		backup: unknown,
		accessToken: string,
		extraHeaders: Record<string, string> = {},
	): Promise<RestoreSummary> {
		const response = await fetch(
			new URL("/api/admin/backup/restore", this.baseUrl),
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${accessToken}`,
					"Content-Type": "application/json",
					...extraHeaders,
				},
				body: JSON.stringify({ passphrase, backup }),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			},
		);
		if (response.status !== 200) {
			throw new BackupApiError(response.status, await readReason(response));
		}
		const body: unknown = await response.json();
		const restored =
			typeof body === "object" && body !== null && "restored" in body
				? body.restored
				: undefined;
		if (
			typeof restored !== "object" ||
			restored === null ||
			!("users" in restored && isCount(restored.users)) ||
			!("products" in restored && isCount(restored.products)) ||
			!("orders" in restored && isCount(restored.orders)) ||
			!("reviews" in restored && isCount(restored.reviews))
		) {
			throw new Error("Unexpected backup restore response");
		}
		return {
			users: restored.users,
			products: restored.products,
			orders: restored.orders,
			reviews: restored.reviews,
		};
	}
}
