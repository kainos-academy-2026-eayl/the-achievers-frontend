import { Router } from "express";

const title = "About Us | Cue Corner";

interface TeamMember {
	name: string;
	role: string;
	bio: string;
	image: string;
}

const teamMembers: TeamMember[] = [
	{
		name: "Jack Luter",
		role: "Aspiring Technologist",
		bio: "Jack is an aspiring technologist who is always eager to learn new tools and turn ideas into working software.",
		image: "/css/images/Jack.jpeg",
	},
	{
		name: "Amelia Zacharska",
		role: "Git-Master",
		bio: "Amelia is our Git-Master, keeping the team's branches, commits and merges in order.",
		image: "/css/images/Amazon.jpeg",
	},
	{
		name: "Ryan Doherty",
		role: "CSS Stylist",
		bio: "Ryan is our CSS stylist, who gives every page its polished look and feel.",
		image: "/css/images/Ryan.jpeg",
	},
	{
		name: "Sophia Toner",
		role: "Client-side JavaScript Enthusiast",
		bio: "Sophia is our client-side JavaScript enthusiast, who loves making pages interactive and responsive.",
		image: "/css/images/Sophilar.jpeg",
	},
];

export function createAboutRouter(): Router {
	const router = Router();

	router.get("/", (_req, res) => {
		res.render("about", {
			title,
			teamMembers,
		});
	});

	return router;
}
