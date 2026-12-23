import { UnauthenticatedError } from "@anbase/errors";

export class SessionExpiredError extends UnauthenticatedError {
  constructor(message = "The session has expired.") {
    super(message);
  }
}

export class InvalidCredentialsError extends UnauthenticatedError {
  constructor(message = "The supplied credentials are invalid.") {
    super(message);
  }
}
