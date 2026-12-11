import { ConflictException, NotFoundException } from "@nestjs/common"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { DatabaseService } from "@/infra/database/database.service"
import { AdminUsersService } from "./admin-users.service"

const rawUser = {
	id: "uuid-1",
	name: "Ana",
	email: "ana@example.com",
	role: "user",
	externalUserId: null,
	createdAt: new Date(),
	passwordHashShouldNeverLeak: "x"
}

const internalAdapter = {
	findUserByEmail: vi.fn(),
	findUserById: vi.fn(),
	updateUser: vi.fn(),
	findCredentialAccount: vi.fn(),
	updatePassword: vi.fn(),
	linkAccount: vi.fn(),
	deleteUserSessions: vi.fn()
}
const hash = vi.fn()
const createUser = vi.fn()
const authService = {
	instance: {
		$context: Promise.resolve({ internalAdapter, password: { hash } })
	},
	api: { createUser }
}
const db = { user: { findMany: vi.fn() } }

describe("AdminUsersService", () => {
	let service: AdminUsersService

	beforeEach(() => {
		vi.resetAllMocks()
		service = new AdminUsersService(
			authService as never,
			db as unknown as DatabaseService
		)
	})

	describe("create", () => {
		it("lower-cases the email, calls createUser without headers and returns the user", async () => {
			internalAdapter.findUserByEmail.mockResolvedValue(null)
			createUser.mockResolvedValue({ user: { id: "uuid-1" } })
			internalAdapter.findUserById.mockResolvedValue(rawUser)

			const result = await service.create({
				name: "Ana",
				email: "Ana@Example.com",
				password: "12345678",
				role: "user",
				externalUserId: "ext-1"
			})

			expect(createUser).toHaveBeenCalledWith({
				body: {
					name: "Ana",
					email: "ana@example.com",
					password: "12345678",
					role: "user",
					data: { externalUserId: "ext-1" }
				}
			})
			expect(result).toEqual({
				id: "uuid-1",
				name: "Ana",
				email: "ana@example.com",
				role: "user",
				externalUserId: null,
				createdAt: rawUser.createdAt
			})
		})

		it("throws 409 when the email exists", async () => {
			internalAdapter.findUserByEmail.mockResolvedValue(rawUser)
			await expect(
				service.create({
					name: "Ana",
					email: "ana@example.com",
					password: "12345678",
					role: "user"
				})
			).rejects.toBeInstanceOf(ConflictException)
			expect(createUser).not.toHaveBeenCalled()
		})

		it("maps a unique-index violation (lost race) to 409", async () => {
			internalAdapter.findUserByEmail.mockResolvedValue(null)
			createUser.mockRejectedValue(
				Object.assign(new Error("wrapped"), { cause: { code: "P2002" } })
			)
			await expect(
				service.create({
					name: "Ana",
					email: "ana@example.com",
					password: "12345678",
					role: "user"
				})
			).rejects.toBeInstanceOf(ConflictException)
		})

		it("rethrows unrelated failures even if the user row now exists", async () => {
			internalAdapter.findUserByEmail.mockResolvedValue(rawUser)
			internalAdapter.findUserByEmail.mockResolvedValueOnce(null)
			createUser.mockRejectedValue(new Error("boom"))
			await expect(
				service.create({
					name: "Ana",
					email: "ana@example.com",
					password: "12345678",
					role: "user"
				})
			).rejects.toThrow("boom")
		})
	})

	describe("findAll", () => {
		it("selects only safe columns", async () => {
			db.user.findMany.mockResolvedValue([rawUser])
			await service.findAll()
			const args = db.user.findMany.mock.calls[0][0]
			expect(Object.keys(args.select).sort()).toEqual(
				["createdAt", "email", "externalUserId", "id", "name", "role"].sort()
			)
		})
	})

	describe("update", () => {
		it("404s for an unknown user", async () => {
			internalAdapter.findUserById.mockResolvedValue(null)
			await expect(service.update("x", { name: "B" })).rejects.toBeInstanceOf(
				NotFoundException
			)
			expect(internalAdapter.updateUser).not.toHaveBeenCalled()
		})

		it("updates only the provided fields, keeping null to clear", async () => {
			internalAdapter.findUserById.mockResolvedValue(rawUser)
			await service.update("uuid-1", { externalUserId: null })
			expect(internalAdapter.updateUser).toHaveBeenCalledWith("uuid-1", {
				externalUserId: null
			})
		})
	})

	describe("setPassword", () => {
		it("404s for an unknown user", async () => {
			internalAdapter.findUserById.mockResolvedValue(null)
			await expect(service.setPassword("x", "12345678")).rejects.toBeInstanceOf(
				NotFoundException
			)
		})

		it("updates the existing credential and revokes all sessions", async () => {
			internalAdapter.findUserById.mockResolvedValue(rawUser)
			internalAdapter.findCredentialAccount.mockResolvedValue({ id: "a" })
			hash.mockResolvedValue("hashed")
			await service.setPassword("uuid-1", "12345678")
			expect(internalAdapter.updatePassword).toHaveBeenCalledWith(
				"uuid-1",
				"hashed"
			)
			expect(internalAdapter.linkAccount).not.toHaveBeenCalled()
			expect(internalAdapter.deleteUserSessions).toHaveBeenCalledWith("uuid-1")
		})

		it("creates the credential account when missing", async () => {
			internalAdapter.findUserById.mockResolvedValue(rawUser)
			internalAdapter.findCredentialAccount.mockResolvedValue(null)
			hash.mockResolvedValue("hashed")
			await service.setPassword("uuid-1", "12345678")
			expect(internalAdapter.linkAccount).toHaveBeenCalledWith({
				providerId: "credential",
				accountId: "uuid-1",
				userId: "uuid-1",
				password: "hashed"
			})
			expect(internalAdapter.deleteUserSessions).toHaveBeenCalledWith("uuid-1")
		})
	})
})
