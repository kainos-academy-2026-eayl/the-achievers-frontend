import { type Request, type Response, Router } from "express";
import {
	type FieldErrors,
	ProfileApiError,
	type ProfileClient,
	type ProfileUpdate,
} from "../clients/profileClient";
import { ProfileFormHelper } from "../helpers/profileFormHelper";

export type ProfileOperations = Pick<
	ProfileClient,
	"get" | "update" | "changePassword"
>;

const title = "My Profile | Cue Corner";
const form = new ProfileFormHelper();
const currency = new Intl.NumberFormat("en-GB", {
	style: "currency",
	currency: "GBP",
});

function renderLoggedOut(res: Response): void {
	res.status(401).render("profile", { title, notLoggedIn: true });
}

function getAuth(req: Request, res: Response) {
	return res.locals.currentUser ? req.session.auth : undefined;
}

export function createProfileRouter(profiles: ProfileOperations): Router {
	const router = Router();

	router.use((_req: Request, res: Response, next) => {
		res.set("Cache-Control", "no-store");
		next();
	});

	router.get("/", async (req: Request, res: Response) => {
		const auth = getAuth(req, res);
		if (!auth) {
			renderLoggedOut(res);
			return;
		}
		try {
			const profile = await profiles.get(auth.accessToken);
			res.render("profile", {
				title,
				account: form.accountSummary(profile),
				creditBalance: currency.format(profile.creditBalance),
				values: form.profileToForm(profile),
				updated: req.query.updated === "1",
				passwordChanged: req.query.passwordChanged === "1",
				mustChangePassword: auth.mustChangePassword === true,
			});
		} catch (error) {
			if (error instanceof ProfileApiError && error.status === 401) {
				renderLoggedOut(res);
				return;
			}
			console.error("Failed to load profile", error);
			res.status(502).render("profile", { title, loadError: true });
		}
	});

	router.post("/", async (req: Request, res: Response) => {
		const auth = getAuth(req, res);
		if (!auth) {
			renderLoggedOut(res);
			return;
		}
		const body: Record<string, unknown> = req.body ?? {};
		const values = form.bodyToForm(body);
		const update: ProfileUpdate = {
			name: values.name ?? "",
			email: values.email ?? "",
			phone: values.phone ?? "",
			homeAddress: form.formToAddress(values, "home"),
			otherAddresses: [
				form.formToAddress(values, "other0"),
				form.formToAddress(values, "other1"),
			],
			currentPassword:
				typeof body.currentPassword === "string" ? body.currentPassword : "",
		};

		const renderErrors = async (
			status: number,
			fieldErrors: FieldErrors,
			formError?: string,
		) => {
			let creditBalance: string | undefined;
			try {
				creditBalance = currency.format(
					(await profiles.get(auth.accessToken)).creditBalance,
				);
			} catch {
				creditBalance = undefined;
			}
			return res.status(status).render("profile", {
				title,
				account: form.accountSummary(auth.user),
				creditBalance,
				values,
				mustChangePassword: auth.mustChangePassword === true,
				fieldErrors: form.toFormErrors(fieldErrors),
				formError:
					formError ??
					"Your changes have not been saved. Please fix the errors below.",
			});
		};

		try {
			const saved = await profiles.update(auth.accessToken, update);
			auth.user = { ...auth.user, name: saved.name, email: saved.email };
			res.redirect(303, "/profile?updated=1");
		} catch (error) {
			if (error instanceof ProfileApiError) {
				if (error.status === 401) {
					renderLoggedOut(res);
					return;
				}
				if (
					(error.status === 400 || error.status === 409) &&
					Object.keys(error.fieldErrors).length > 0
				) {
					await renderErrors(error.status, error.fieldErrors);
					return;
				}
			}
			console.error("Failed to update profile", error);
			await renderErrors(
				502,
				{},
				"We couldn't save your changes right now. Please try again.",
			);
		}
	});

	router.post("/password", async (req: Request, res: Response) => {
		const auth = getAuth(req, res);
		if (!auth) {
			renderLoggedOut(res);
			return;
		}
		const body: Record<string, unknown> = req.body ?? {};
		const read = (key: string) =>
			typeof body[key] === "string" ? (body[key] as string) : "";
		const currentPassword = read("passwordCurrent");
		const newPassword = read("passwordNew");

		const renderPasswordErrors = async (
			status: number,
			passwordErrors: Record<string, string>,
			passwordError = "Your password has not been changed. Please fix the errors below.",
		) => {
			try {
				const profile = await profiles.get(auth.accessToken);
				res.status(status).render("profile", {
					title,
					account: form.accountSummary(profile),
					creditBalance: currency.format(profile.creditBalance),
					values: form.profileToForm(profile),
					mustChangePassword: auth.mustChangePassword === true,
					// Keys are prefixed with "password" so they only match the password form.
					fieldErrors: passwordErrors,
					passwordError,
				});
			} catch (error) {
				if (error instanceof ProfileApiError && error.status === 401) {
					renderLoggedOut(res);
					return;
				}
				console.error("Failed to load profile", error);
				res.status(502).render("profile", { title, loadError: true });
			}
		};

		if (newPassword !== read("passwordConfirm")) {
			await renderPasswordErrors(400, {
				passwordConfirm: "The new passwords do not match",
			});
			return;
		}

		try {
			await profiles.changePassword(auth.accessToken, {
				currentPassword,
				newPassword,
			});
			auth.mustChangePassword = false;
			res.redirect(303, "/profile?passwordChanged=1#change-password");
		} catch (error) {
			if (error instanceof ProfileApiError) {
				if (error.status === 401) {
					renderLoggedOut(res);
					return;
				}
				if (error.status === 400 && Object.keys(error.fieldErrors).length > 0) {
					await renderPasswordErrors(400, {
						passwordCurrent: error.fieldErrors.currentPassword ?? "",
						passwordNew: error.fieldErrors.newPassword ?? "",
					});
					return;
				}
			}
			console.error("Failed to change password", error);
			await renderPasswordErrors(
				502,
				{},
				"We couldn't change your password right now. Please try again.",
			);
		}
	});

	return router;
}
