Feature: Private account access
  As a visitor or registered user
  I want to create an account, sign in, and sign out
  So that only I can see and manage my saved tasks

  Rule: A visitor can create a private account
    Scenario: New user creates an account and signs in immediately
      Given I am signed out using persistent storage
      When I create an account with username "taylor" and password "secret-pass"
      Then I see that I am signed in as "taylor"
      And I see an empty task list
      And the account password is not stored in plaintext

    Scenario: First registered user claims legacy unassigned tasks
      Given an existing database has unassigned legacy tasks:
        | Buy milk |
      And I am signed out
      When I create an account with username "taylor" and password "secret-pass"
      Then I see that I am signed in as "taylor"
      And I see the tasks:
        | Buy milk |

    Scenario: Duplicate account creation is refused
      Given an account exists for username "taylor" with password "secret-pass"
      And I am signed out
      When I try to create an account with username "taylor" and password "other-pass"
      Then I see the authentication error "Username already taken"
      And I remain signed out

    Scenario: Invalid credentials do not create an account or session
      Given I am signed out using persistent storage
      When I request account creation with invalid credentials
      Then the registration request is refused without a session

  Rule: An existing user can sign in with valid credentials
    Scenario: Returning user signs in and sees their account
      Given an account exists for username "taylor" with password "secret-pass" with tasks:
        | Buy milk |
      And I am signed out
      When I sign in with username "taylor" and password "secret-pass"
      Then I see that I am signed in as "taylor"
      And I see the tasks:
        | Buy milk |

    Scenario Outline: Incorrect credentials do not reveal which credential was wrong
      Given an account exists for username "taylor" with password "secret-pass"
      And I am signed out
      When I try to sign in with username "<username>" and password "<password>"
      Then I see the authentication error "Invalid username or password"
      And I remain signed out

      Examples:
        | username | password    |
        | taylor   | wrong-pass  |
        | unknown  | secret-pass |

  Rule: A signed-in user can sign out
    Scenario: Signing out returns to the sign-in screen
      Given I am signed in as "taylor"
      When I sign out
      Then I remain signed out
      And the ended session can no longer access tasks

  Rule: Tasks are hidden when signed out and isolated per user
    Only the owning account can read, update, or delete a saved task.
    Scenario: Signed-out visitors cannot view or access tasks
      Given I am signed out
      Then I do not see the task list
      And unauthenticated task requests are rejected

    Scenario: Users only see their own saved tasks
      Given an account exists for username "taylor" with password "secret-pass" with tasks:
        | Buy milk |
      And an account exists for username "alex" with password "alex-pass" with tasks:
        | Walk dog |
      And I am signed out
      When I sign in with username "taylor" and password "secret-pass"
      Then I see the tasks:
        | Buy milk |
      And I do not see the task "Walk dog"
