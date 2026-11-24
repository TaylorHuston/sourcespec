Feature: Manage tasks
  As a signed-in user
  I want to add, complete, reopen, and remove tasks
  So that my todo list reflects what I still need to do

  Rule: Signed-in users can add non-empty tasks that persist
    Scenario: Adding a valid task displays it and persists across reloads
      Given I am signed in as "taylor" using persistent storage
      When I add a task "  Buy milk  "
      Then the task "Buy milk" is active
      And I see the status "1 remaining"
      And the new task draft still contains ""
      When I restart the local service and reopen the app
      Then the task "Buy milk" is active
      And I see the status "1 remaining"

    Scenario Outline: Blank tasks cannot be added
      Given I am signed in as "taylor"
      When I enter a blank task "<input>"
      Then adding the task is prevented
      And I see an empty task list
      And I see the status "0 remaining"

      Examples:
        | input           |
        | empty           |
        | whitespace only |

    Scenario: Save failure keeps the draft and shows an error
      Given I am signed in as "taylor"
      And the next task save will fail
      When I add a task "Buy milk"
      Then I see the task error "Could not add task. Try again."
      And the new task draft still contains "Buy milk"
      And I see an empty task list

  Rule: Signed-in users can complete and reopen tasks
    Scenario: Marking an active task completed updates the remaining count
      Given I am signed in as "taylor" with tasks:
        | Buy milk |
      When I toggle the task "Buy milk"
      Then the task "Buy milk" is completed
      And I see the status "0 remaining"
      When I reload the app
      Then the task "Buy milk" is completed

    Scenario: Reopening a completed task makes it active again
      Given I am signed in as "taylor" with completed tasks:
        | Buy milk |
      When I toggle the task "Buy milk"
      Then the task "Buy milk" is active
      And I see the status "1 remaining"
      When I reload the app
      Then the task "Buy milk" is active

  Rule: Signed-in users can remove tasks
    Scenario: Removing a task deletes it from the list
      Given I am signed in as "taylor" with tasks:
        | Buy milk |
      When I remove the task "Buy milk"
      Then I do not see the task "Buy milk"
      And I see an empty task list
      And I see the status "0 remaining"
      When I reload the app
      Then I do not see the task "Buy milk"

    Scenario: Removal failure keeps the task visible and reports an error
      Given I am signed in as "taylor" with tasks:
        | Buy milk |
      And the next task removal will fail
      When I remove the task "Buy milk"
      Then I see the task error "Could not remove task. Try again."
      And the task "Buy milk" is active
      And I see the status "1 remaining"
