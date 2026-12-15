import { beforeEach, describe, expect, it, vi } from "vitest"
import { AdminUsersController } from "./admin-users.controller"
import type { AdminUsersService } from "./admin-users.service"
import type { AdminUser } from "./entities/admin-user.entity"

const user: AdminUser = {
	id: "uuid-1",
	name: "Ana",
	email: "ana@example.com",
	role: "user",
	externalUserId: null,
	createdAt: new Date()
}

const service = {
	create: vi.fn(),
	findAll: vi.fn(),
	update: vi.fn(),
	setPassword: vi.fn()
} as unknown as AdminUsersService

describe("AdminUsersController", () => {
	let controller: AdminUsersController

	beforeEach(() => {
		vi.clearAllMocks()
		controller = new AdminUsersController(service)
	})

	it("create delegates to the service", async () => {
		const dto = {
			name: "Ana",
			email: "ana@example.com",
			password: "12345678",
			role: "user" as const
		}
		vi.mocked(service.create).mockResolvedValue(user)
		expect(await controller.create(dto)).toEqual(user)
		expect(service.create).toHaveBeenCalledWith(dto)
	})

	it("findAll delegates to the service", async () => {
		vi.mocked(service.findAll).mockResolvedValue([user])
		expect(await controller.findAll()).toEqual([user])
	})

	it("update delegates with id and dto", async () => {
		vi.mocked(service.update).mockResolvedValue(user)
		await controller.update("uuid-1", { role: "admin" })
		expect(service.update).toHaveBeenCalledWith("uuid-1", { role: "admin" })
	})

	it("setPassword passes only the password string", async () => {
		await controller.setPassword("uuid-1", { password: "12345678" })
		expect(service.setPassword).toHaveBeenCalledWith("uuid-1", "12345678")
	})
})
