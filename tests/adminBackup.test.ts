import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { BackupApiError } from "../src/clients/backupClient";

const credentials = { email: "admin@example.com", password: "Password123!" };
const passphrase = "correct horse battery staple";
const backupFile = JSON.stringify({
	format: "the-achievers-backup",
	version: 1,
});

function token(role: "admin" | "user") {
	const claims = {
		sub: "1",
		iss: "the-achievers-backend",
		aud: "the-achievers-api",
		role,
		exp: Math.floor(Date.now() / 1000) + 3600,
	};
	return `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test-signature`;
}

async function setup(role: "admin" | "user" = "admin") {
	const accessToken = token(role);
	vi.spyOn(globalThis, "fetch").mockImplementation(
		async () =>
			new Response(
				JSON.stringify({
					accessToken,
					tokenType: "Bearer",
					expiresIn: 3600,
					user: {
						...credentials,
						name: "Admin",
						createdAt: "2026-01-01T00:00:00Z",
					},
				}),
				{ headers: { "Content-Type": "application/json" } },
			),
	);
	const backupClient = { download: vi.fn(), restore: vi.fn() };
	const app = createApp(
		{ getAll: async () => [] },
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		backupClient,
	);
	const agent = request.agent(app);
	await agent.post("/login").type("form").send(credentials).expect(303);
	return { app, agent, backupClient, accessToken };
}

async function csrfFrom(agent: ReturnType<typeof request.agent>) {
	const page = await agent.get("/admin/backup").expect(200);
	const csrfToken = page.text.match(
		/name="csrfToken" value="([a-f0-9]+)"/,
	)?.[1];
	if (!csrfToken) throw new Error("Missing backup CSRF token");
	return csrfToken;
}

function restore(
	agent: ReturnType<typeof request.agent>,
	csrfToken: string,
	file = backupFile,
) {
	return agent
		.post("/admin/backup/restore")
		.field("csrfToken", csrfToken)
		.field("passphrase", passphrase)
		.attach("backupFile", Buffer.from(file), "achievers-backup.json");
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("Admin backup and restore", () => {
	it("blocks non-admins and anonymous users from every backup route", async () => {
		const { app, agent, backupClient } = await setup("user");
		await agent.get("/admin/backup").expect(403);
		await agent
			.post("/admin/backup/download")
			.type("form")
			.send({ passphrase, confirmPassphrase: passphrase })
			.expect(403);
		await agent
			.post("/admin/backup/restore")
			.attach("backupFile", Buffer.from(backupFile), "backup.json")
			.expect(403);
		await request(app)
			.get("/admin/backup")
			.expect(303)
			.expect("Location", "/login");
		expect(backupClient.download).not.toHaveBeenCalled();
		expect(backupClient.restore).not.toHaveBeenCalled();
	});

	it("shows the backup page with the ticket's warnings and a dashboard link", async () => {
		const { agent } = await setup();
		const page = await agent.get("/admin/backup").expect(200);
		expect(page.headers["cache-control"]).toBe("no-store");
		expect(page.text).toContain("If the passphrase is lost");
		expect(page.text).toContain("Never commit them to Git");
		expect(page.text).toContain('enctype="multipart/form-data"');
		expect((await agent.get("/admin").expect(200)).text).toContain(
			'href="/admin/backup"',
		);
	});

	it("downloads the backup as an attachment, forwarding the token and client IP", async () => {
		const { agent, backupClient, accessToken } = await setup();
		backupClient.download.mockResolvedValue(backupFile);
		const csrfToken = await csrfFrom(agent);

		const response = await agent
			.post("/admin/backup/download")
			.type("form")
			.send({ csrfToken, passphrase, confirmPassphrase: passphrase })
			.expect(200);

		expect(response.headers["content-disposition"]).toMatch(
			/^attachment; filename="achievers-backup-.+\.json"$/,
		);
		expect(response.text).toBe(backupFile);
		expect(backupClient.download).toHaveBeenCalledExactlyOnceWith(
			passphrase,
			accessToken,
			{ "X-Forwarded-For": expect.any(String) },
		);
	});

	it.each([
		[
			{ passphrase, confirmPassphrase: "something else entirely" },
			"do not match",
		],
		[{ passphrase: "short", confirmPassphrase: "short" }, "between 12 and 128"],
	])(
		"rejects invalid passphrases before calling the backend",
		async (fields, message) => {
			const { agent, backupClient } = await setup();
			const csrfToken = await csrfFrom(agent);
			const response = await agent
				.post("/admin/backup/download")
				.type("form")
				.send({ csrfToken, ...fields })
				.expect(400);
			expect(response.text).toContain(message);
			expect(backupClient.download).not.toHaveBeenCalled();
		},
	);

	it("explains when the backup is too large to restore", async () => {
		const { agent, backupClient } = await setup();
		const reason =
			"The database is too large to back up within the restore size limit";
		backupClient.download.mockRejectedValue(new BackupApiError(422, reason));
		const csrfToken = await csrfFrom(agent);

		const response = await agent
			.post("/admin/backup/download")
			.type("form")
			.send({ csrfToken, passphrase, confirmPassphrase: passphrase })
			.expect(422);

		expect(response.text).toContain(reason);
		expect(response.headers["content-disposition"]).toBeUndefined();
	});

	it("rejects downloads and restores without a valid CSRF token", async () => {
		const { agent, backupClient } = await setup();
		await csrfFrom(agent);
		await agent
			.post("/admin/backup/download")
			.type("form")
			.send({ csrfToken: "wrong", passphrase, confirmPassphrase: passphrase })
			.expect(403);
		await restore(agent, "wrong").expect(403);
		expect(backupClient.download).not.toHaveBeenCalled();
		expect(backupClient.restore).not.toHaveBeenCalled();
	});

	it("restores an uploaded backup and shows what was restored", async () => {
		const { agent, backupClient, accessToken } = await setup();
		backupClient.restore.mockResolvedValue({
			users: 3,
			products: 15,
			orders: 2,
			reviews: 1,
		});
		const response = await restore(agent, await csrfFrom(agent)).expect(200);

		expect(response.text).toContain(
			"Backup restored: 3 accounts, 15 products, 2 orders and 1 reviews.",
		);
		expect(backupClient.restore).toHaveBeenCalledExactlyOnceWith(
			passphrase,
			JSON.parse(backupFile),
			accessToken,
			{ "X-Forwarded-For": expect.any(String) },
		);
	});

	it("rejects a file that is not JSON without calling the backend", async () => {
		const { agent, backupClient } = await setup();
		const response = await restore(
			agent,
			await csrfFrom(agent),
			"not json",
		).expect(400);
		expect(response.text).toContain("Choose a backup file");
		expect(backupClient.restore).not.toHaveBeenCalled();
	});

	it.each([
		[400, "Backup could not be decrypted. Check the passphrase and file"],
		[409, "Restore only works on a freshly started database"],
	])("explains a %i from the backend", async (status, message) => {
		const { agent, backupClient } = await setup();
		backupClient.restore.mockRejectedValue(
			new BackupApiError(
				status,
				"Backup could not be decrypted. Check the passphrase and file",
			),
		);
		const response = await restore(agent, await csrfFrom(agent)).expect(status);
		expect(response.text).toContain(message);
	});

	it("sends the admin to log in again when the backend rejects the session", async () => {
		const { agent, backupClient } = await setup();
		backupClient.restore.mockRejectedValue(new BackupApiError(401));
		await restore(agent, await csrfFrom(agent))
			.expect(303)
			.expect("Location", "/login");
	});
});
