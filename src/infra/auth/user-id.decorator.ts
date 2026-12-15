import { createParamDecorator, type ExecutionContext } from "@nestjs/common"

type RequestWithSession = { session?: { user?: { id?: string } } }

// Id of the signed-in user, taken from the session the global AuthGuard
// attached to the request. The client never sends it: controllers receive it
// here and pass it down to every service and repository call (tenancy).
export const UserId = createParamDecorator(
	(_data: unknown, context: ExecutionContext): string => {
		const request = context.switchToHttp().getRequest<RequestWithSession>()
		const id = request.session?.user?.id
		if (!id) {
			// The global guard rejects anonymous requests first, so this means a
			// route was marked @AllowAnonymous() but still asks for a user.
			throw new Error("UserId used on a route without an authenticated session")
		}
		return id
	}
)
