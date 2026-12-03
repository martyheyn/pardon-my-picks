import { prisma } from '$lib/server/prisma';
import { generateSecureRandomString, toPublicUser } from '$lib/utils/helpers';
import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';

import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import {
	AWS_REGION,
	AWS_S3_BUCKET_NAME,
	AWS_ACCESS_KEY_ID,
	AWS_SECRET_ACCESS_KEY
} from '$env/static/private';

import type { Actions, PageServerLoad } from './$types';

const ProfileFormSchema = z.object({
	username: z.string().min(6),
	email: z.string().email()
});

// Create S3 client instance
const credentials = {
	accessKeyId: AWS_ACCESS_KEY_ID,
	secretAccessKey: AWS_SECRET_ACCESS_KEY
};
const s3Client = new S3Client({ region: AWS_REGION, credentials });

// Function to upload photo to S3
const uploadPhotoToS3 = async (photoFile: File, username: string) => {
	// reformat photoFile to be an ArrayBuffer
	const blob = new Blob([photoFile]);
	const arrayBuffer = await new Response(blob).arrayBuffer();
	const buffer = Buffer.from(arrayBuffer);

	// Define parameters for uploading
	const params = {
		Bucket: AWS_S3_BUCKET_NAME,
		Key: `${username}-${generateSecureRandomString(10)}`, // Key must be unique for each photo
		Body: buffer,
		ContentType: photoFile.type // Set the content type
	};

	// Create PutObjectCommand
	const command = new PutObjectCommand(params);

	// Upload photo to S3
	try {
		await s3Client.send(command);
		return params.Key;
	} catch (err) {
		console.error('Error uploading photo:', err);
	}
};

export const load: PageServerLoad = async ({ locals, params }) => {
	let usersProfile: boolean = false;
	const { username } = params;

	if (locals.user && locals.user.username === username) {
		usersProfile = true;
	}

	// make sure it is the right user
	const existingUser = await prisma.user.findUnique({
		where: {
			username: username
		},
		include: {
			fade: true,
			tail: true,
			picks: {
				orderBy: {
					week: 'desc'
				}
			}
		}
	});

	if (!existingUser) {
		redirect(303, '/');
		// set message to user that profile does not exist in alert
	}

	// initialize forms
	const form = await superValidate(zod(ProfileFormSchema));

	// anyone can load anyone's profile, so only the public fields go out - email only on your own
	const user = toPublicUser(existingUser, { self: usersProfile });

	// get the statsssss
	const tails = existingUser.tail;
	const markedTails = tails.filter((tail) => tail.winner !== null);
	const fades = existingUser.fade;
	const markedFades = fades.filter((fade) => fade.winner !== null);

	return {
		user: user,
		stats: {
			tails: {
				total: tails.length,
				wins: markedTails.length > 0 ? markedTails.filter((tail) => tail.winner).length : 0,
				pushes: markedTails.length > 0 ? markedTails.filter((tail) => tail.push).length : 0,
				losses:
					markedTails.length > 0
						? markedTails.filter((tail) => !tail.winner && !tail.push).length
						: 0
			},
			fades: {
				total: fades.length,
				wins: markedFades.length > 0 ? markedFades.filter((fade) => fade.winner).length : 0,
				pushes: markedFades.length > 0 ? markedFades.filter((fade) => fade.push).length : 0,
				losses:
					markedFades.length > 0
						? markedFades.filter((fade) => !fade.winner && !fade.push).length
						: 0
			}
		},
		picks: existingUser.picks,
		usersProfile,
		form
	};
};

export const actions: Actions = {
	updateUserData: async (event) => {
		const { user, session } = event.locals;
		if (!(user && session)) {
			// TODO:: throw message to on next screen
			redirect(303, '/login');
		}

		// get all the user input, or only one input at a time?
		const form = await superValidate(event, zod(ProfileFormSchema));
		const { username, email } = form.data;

		// get existing user data and see if values are different
		if (email === user.email && username === user.username) {
			return;
		}

		// check that email and username are unique
		if (username !== user.username) {
			const existingUser = await prisma.user.findUnique({
				where: {
					username: username
				}
			});

			if (existingUser) {
				return fail(400, {
					error: true,
					message: 'Username is already taken',
					uploadPic: false
				});
			}
		}

		if (email !== user.email) {
			const existingEmail = await prisma.user.findUnique({
				where: {
					email: email?.toString()
				}
			});

			if (existingEmail) {
				return fail(400, {
					error: true,
					message: 'Email is already taken',
					uploadPic: false
				});
			}
		}

		// TODO:: More of a secruity thought: what if a user an email is used like 100 times?
		// Should put a limit on how many times an email can be used or how many accounts a machine can create

		const updatedUser = await prisma.user.update({
			where: {
				id: user.id
			},
			data: {
				username: username || user.username,
				email: email || user.email
			}
		});

		if (!updatedUser) {
			return fail(500, {
				error: true,
				message: 'Could not update user',
				uploadPic: false
			});
		}

		return {
			success: true,
			message: 'User data updated',
			uploadPic: false
		};
	},

	uploadPic: async (event) => {
		const { user, session } = event.locals;
		if (!(user && session)) {
			redirect(303, '/login');
		}

		const form = await event.request.formData();
		// const form = await superValidate(event, zod(ProfilePicFormSchema));
		const image = form.get('avatar');

		if (!(image instanceof File) || image.size === 0) {
			return fail(400, {
				error: true,
				message: 'Please choose a photo to upload',
				uploadPic: true
			});
		}

		// check if user already has a profile picture, if so delete it
		if (user.avatar) {
			const deleteParams = {
				Bucket: AWS_S3_BUCKET_NAME,
				Key: user.avatar
			};

			try {
				await s3Client.send(new DeleteObjectCommand(deleteParams));
			} catch (err) {
				console.error('Error deleting photo:', err);
				return {
					success: false,
					message: 'Error updating profile picture. Please try again later.'
				};
			}
		}

		const profPicKey = await uploadPhotoToS3(image, user.username);

		// store photo-key in database
		const updatedUser = await prisma.user.update({
			where: {
				id: user.id
			},
			data: {
				avatar: profPicKey
			}
		});

		if (!updatedUser) {
			return fail(500, {
				message: 'Could not update user',
				error: true,
				uploadPic: true
			});
		}

		// return saved breadcrumb
		return {
			success: true,
			message: 'Profile picture updated',
			avatar: profPicKey,
			uploadPic: true
		};
	}
};
