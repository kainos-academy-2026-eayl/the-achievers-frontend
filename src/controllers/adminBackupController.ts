import { type Request, type Response, Router } from "express";
import multer from "multer";
import { BackupApiError, type BackupClient } from "../clients/backupClient";
import { forwardedForHeader } from "../forwardedFor";
import { requireAdmin } from "../middleware/authMiddleware";
import { getCsrfToken, hasValidCsrfToken } from "./adminController";

const title = "Backup and restore | Cue Corner";
const PASSPHRASE_MIN = 12;
const PASSPHRASE_MAX = 128;
// Matches the backend restore limit.
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const upload = multer({
	storage: multer.memoryStorage(),
	limits: {
		fileSize: MAX_FILE_BYTES,
		files: 1,
		fields: 2,
		fieldSize: 1024,
	},
}).single("backupFile");

type BackupMessages = { downloadError?: string; restoreError?: string };

function renderPage(
	req: Request,
	res: Response,
	status: number,
	data: BackupMessages & { restored?: unknown } = {},
) {
	res.status(status).render("admin-backup", {
		title,
		csrfToken: getCsrfToken(req),
		...data,
	});
}

// Maps backend failures to the same session/permission handling as the other
// admin pages, showing the message beside the form that failed.
function handleApiError(
	error: unknown,
	req: Request,
	res: Response,
	field: keyof BackupMessages,
	failureMessage: string,
) {
	if (error instanceof BackupApiError) {
		if (error.status === 401) {
			delete req.session.auth;
			delete req.session.adminCsrfToken;
			res.redirect(303, "/login");
			return;
		}
		if (error.status === 403) {
			res.status(403).render("admin", {
				title: "Admin dashboard | Cue Corner",
				notAllowed: true,
			});
			return;
		}
		// 400 (bad file or passphrase) and 422 (backup too large to restore) carry
		// messages written for admins by the backend.
		if (error.status === 400 || error.status === 422) {
			renderPage(req, res, error.status, {
				[field]: error.reason ?? "The backup request was not valid.",
			});
			return;
		}
		if (error.status === 409) {
			renderPage(req, res, 409, {
				[field]:
					"Restore only works on a freshly started database, before anyone has added accounts, orders or reviews. Nothing was changed.",
			});
			return;
		}
	}
	console.error(`Backup request failed (${field})`, error);
	renderPage(req, res, 502, { [field]: failureMessage });
}

export function createAdminBackupRouter(
	backupClient: Pick<BackupClient, "download" | "restore">,
): Router {
	const router = Router();
	router.use((_req, res, next) => {
		res.set("Cache-Control", "no-store");
		next();
	});
	router.use(requireAdmin);

	router.get("/", (req, res) => {
		renderPage(req, res, 200);
	});

	router.post("/download", async (req, res) => {
		const auth = req.session.auth;
		if (!auth) {
			res.redirect(303, "/login");
			return;
		}
		if (!hasValidCsrfToken(req)) {
			console.warn("Rejected backup download with an invalid CSRF token");
			renderPage(req, res, 403, {
				downloadError: "Invalid form session. Please try again.",
			});
			return;
		}
		const { passphrase, confirmPassphrase } = req.body ?? {};
		if (
			typeof passphrase !== "string" ||
			passphrase.length < PASSPHRASE_MIN ||
			passphrase.length > PASSPHRASE_MAX
		) {
			renderPage(req, res, 400, {
				downloadError: `Choose a passphrase between ${PASSPHRASE_MIN} and ${PASSPHRASE_MAX} characters.`,
			});
			return;
		}
		if (passphrase !== confirmPassphrase) {
			renderPage(req, res, 400, {
				downloadError: "The passphrases do not match.",
			});
			return;
		}
		try {
			const file = await backupClient.download(
				passphrase,
				auth.accessToken,
				forwardedForHeader(req),
			);
			const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
			res
				.status(200)
				.attachment(`achievers-backup-${timestamp}.json`)
				.type("application/json")
				.send(file);
		} catch (error) {
			handleApiError(
				error,
				req,
				res,
				"downloadError",
				"The backup could not be created. Please try again.",
			);
		}
	});

	router.post("/restore", (req, res) => {
		upload(req, res, async (uploadError: unknown) => {
			if (uploadError) {
				const tooLarge =
					uploadError instanceof multer.MulterError &&
					uploadError.code === "LIMIT_FILE_SIZE";
				renderPage(req, res, tooLarge ? 413 : 400, {
					restoreError: tooLarge
						? "The backup file is larger than 25 MB."
						: "The upload could not be read. Choose the backup file and try again.",
				});
				return;
			}
			const auth = req.session.auth;
			if (!auth) {
				res.redirect(303, "/login");
				return;
			}
			if (!hasValidCsrfToken(req)) {
				console.warn("Rejected backup restore with an invalid CSRF token");
				renderPage(req, res, 403, {
					restoreError: "Invalid form session. Please try again.",
				});
				return;
			}
			const passphrase: unknown = req.body?.passphrase;
			if (
				typeof passphrase !== "string" ||
				!passphrase ||
				passphrase.length > PASSPHRASE_MAX
			) {
				renderPage(req, res, 400, {
					restoreError: "Enter the passphrase used to create the backup.",
				});
				return;
			}
			let backup: unknown;
			try {
				backup = JSON.parse(req.file?.buffer.toString("utf8") ?? "");
			} catch {
				renderPage(req, res, 400, {
					restoreError: "Choose a backup file downloaded from this page.",
				});
				return;
			}
			try {
				const restored = await backupClient.restore(
					passphrase,
					backup,
					auth.accessToken,
					forwardedForHeader(req),
				);
				renderPage(req, res, 200, { restored });
			} catch (error) {
				handleApiError(
					error,
					req,
					res,
					"restoreError",
					"We could not confirm the restore. Check the shop data before trying again.",
				);
			}
		});
	});

	return router;
}
